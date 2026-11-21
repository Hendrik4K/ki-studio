"use client"

import { useEffect, useState } from "react"
import type { ReactNode } from "react"
import { Check, PersonStanding, Plus, X } from "lucide-react"

import { listDazPoses, listRooms } from "@/generation/actions"
import {
  kreaOfRealismus,
  naeheOfTreue,
  shotFromText,
  shotLabel,
} from "@/lib/studio/fashion-flow"
import type { FlowBlock } from "@/lib/studio/fashion-flow"
import { useEigenePosen } from "@/lib/studio/posen-namen"
import {
  SHOTS_POSEN_FIGUR,
  shotPlan,
  shotRefName,
  shotsKiMax,
  shotsModellArt,
  shotsPoseArt,
} from "@/lib/studio/shots-ki"
import type {
  ShotPose,
  ShotsKiEingaenge,
  ShotsModellArt,
  ShotsPoseArt,
} from "@/lib/studio/shots-ki"
import { cn } from "@/lib/utils"
import { Slider } from "@/components/ui/slider"
import { PromptFeld } from "@/components/studio/prompt-feld"
import {
  PosenWahl,
  isDazPosen,
  poseTitel,
} from "@/components/studio/blender-model-block"
import type { DazPose } from "@/components/studio/blender-model-block"

/** what a new Shots block starts with – two shots to show how it goes */
export const SHOTS_START = [
  "Fernshot, ganze Figur von vorne",
  "Closeup vom Knopf an der Jacke",
]

const TREUE_NAME = {
  "sehr nah": "beim Render",
  nah: "nah",
  locker: "locker",
  frei: "frei",
} as const

function SliderRow({
  title,
  value,
  shown,
  hint,
  left,
  right,
  disabled,
  onChange,
}: {
  title: string
  value: number
  shown: string
  hint: string
  left: string
  right: string
  disabled: boolean
  onChange: (value: number) => void
}) {
  return (
    <div className="flex flex-col" title={hint}>
      <span className="flex items-baseline justify-between text-q-caption-sm-regular">
        <span className="text-q-text-secondary">{title}</span>
        <span className="font-semibold text-primary">{shown}</span>
      </span>
      <Slider
        aria-label={title}
        min={0}
        max={1}
        step={0.01}
        disabled={disabled}
        value={[value]}
        onValueChange={(next) => onChange(Array.isArray(next) ? next[0] : next)}
        className="cursor-pointer [&>div]:py-2.5"
      />
      <span className="flex justify-between text-[10px] leading-none text-q-text-tertiary">
        <span>{left}</span>
        <span>{right}</span>
      </span>
    </div>
  )
}

/** A switch of two (Hendrik 21.11.2026: „Blender-Modell | AI-Modell“, „Pose beschreiben |
    Blender-Pose“) – the chosen side lime. */
function Weiche<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string
  value: T
  options: [id: T, name: string, hint: string][]
  disabled: boolean
  onChange: (value: T) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid grid-cols-2 gap-0.5 rounded-lg border border-white/10 bg-black/20 p-0.5"
    >
      {options.map(([id, name, hint]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          disabled={disabled}
          title={hint}
          onClick={() => value !== id && onChange(id)}
          className={cn(
            "rounded-md py-1 text-[12px] font-semibold transition-colors disabled:opacity-50",
            value === id
              ? "bg-primary text-black"
              : "text-q-text-secondary hover:text-foreground"
          )}
        >
          {name}
        </button>
      ))}
    </div>
  )
}

/** The DAZ poses (Grundposen, Karate) with their own names – read once „Blender-Pose“ is on. */
function useShotPosen(an: boolean): DazPose[] {
  const [roh, setRoh] = useState<DazPose[]>([])
  useEffect(() => {
    if (!an || roh.length) return
    let live = true
    listDazPoses(SHOTS_POSEN_FIGUR)
      .then((answer) => {
        if (live && isDazPosen(answer)) setRoh(answer.posen)
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [an, roh.length])
  return useEigenePosen(roh)
}

/** One shot's pose: its small picture and name; a click opens the poses (the shared PosenWahl). */
function ShotPoseWahl({
  pose,
  posen,
  offen,
  disabled,
  onOffen,
  onWahl,
}: {
  pose: ShotPose | null
  posen: DazPose[]
  offen: boolean
  disabled: boolean
  onOffen: () => void
  onWahl: (pose: ShotPose | null) => void
}) {
  const [gruppe, setGruppe] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        disabled={disabled}
        onClick={onOffen}
        aria-expanded={offen}
        title="Eine Pose aus der DAZ-Posen-Bibliothek – ihre Körperhaltung geht als Referenzbild mit (als graue Gliederpuppe)"
        className={cn(
          "flex items-center gap-2 rounded-md border bg-black/20 p-1 text-left transition-colors disabled:opacity-50",
          offen
            ? "border-[#e87d0d]"
            : "border-white/10 hover:border-[#e87d0d]/60"
        )}
      >
        <span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded bg-black/30">
          {pose?.bild ? (
            // eslint-disable-next-line @next/next/no-img-element -- the pose's own small picture
            <img
              src={pose.bild}
              alt=""
              className={cn(
                "absolute inset-0 size-full object-cover",
                pose.spiegeln && "-scale-x-100"
              )}
            />
          ) : (
            <PersonStanding className="size-5 text-q-text-tertiary" />
          )}
        </span>
        <span className="min-w-0 flex-1 truncate text-[11px] text-q-text-secondary">
          {pose ? (
            <>
              Pose:{" "}
              <span className="font-semibold text-foreground">{pose.name}</span>
            </>
          ) : (
            "Pose wählen …"
          )}
        </span>
      </button>
      {offen ? (
        <PosenWahl
          posen={posen}
          gewaehlt={pose?.pfad}
          gruppe={gruppe ?? posen[0]?.gruppe ?? ""}
          disabled={disabled}
          ohne={{ text: "Pose steht im Text", onWahl: () => onWahl(null) }}
          onGruppe={setGruppe}
          onWahl={(pfad) => {
            const p = posen.find((q) => q.pfad === pfad)
            if (p)
              onWahl({
                pfad: p.pfad,
                name: poseTitel(p, posen),
                ...(p.bild ? { bild: p.bild } : {}),
                ...(p.spiegeln ? { spiegeln: true } : {}),
              })
          }}
        />
      ) : null}
    </div>
  )
}

/** what the workshop reads at the Shots' inputs (see shotsEingaenge in fashion-workshop.tsx) */
export type ShotsEingaenge = ShotsKiEingaenge & {
  verbunden: Record<string, boolean>
}

/**
 * Baustein „Shots“: one text field per picture, "+" adds one. Under each field what the camera
 * will do (read from the words), under all of them the two sliders.
 *
 * On top the switch „Blender-Modell | AI-Modell“ (AI Studio, 21.11.2026, lib/studio/shots-ki.ts):
 * with „AI-Modell“ FLUX 3 Klein paints each shot from the KI-Person – under each field then which
 * Referenzbilder go along (and which do not fit), the sliders are grey; a second switch „Pose
 * beschreiben | Blender-Pose“ gives each shot a DAZ pose.
 */
export function ShotsEditor({
  block,
  disabled,
  onPatch,
  eingaenge,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
  eingaenge?: ShotsEingaenge
}) {
  const shots = block.shots ?? SHOTS_START
  const treue = block.treue ?? 0.35
  const realismus = block.realismus ?? 0.3
  const krea = kreaOfRealismus(realismus)
  const ki = shotsModellArt(block) === "ki"
  const mitPose = ki && shotsPoseArt(block) === "blender"
  const posen = useShotPosen(mitPose)
  // the shot whose poses are open (one at a time)
  const [poseOffen, setPoseOffen] = useState<number | null>(null)
  const shotPosen = block.shotPosen ?? []
  const ein: ShotsKiEingaenge = eingaenge ?? { gegenstaende: [] }
  const max = shotsKiMax()
  // a shot taken out takes its pose along
  const entfernen = (i: number) =>
    onPatch({
      shots: shots.filter((_, j) => j !== i),
      ...(block.shotPosen
        ? { shotPosen: block.shotPosen.filter((_, j) => j !== i) }
        : {}),
    })
  const set = (next: string[]) => onPatch({ shots: next })
  const setPose = (i: number, pose: ShotPose | null) => {
    const next = shots.map((_, j) => (j === i ? pose : (shotPosen[j] ?? null)))
    onPatch({ shotPosen: next.some(Boolean) ? next : undefined })
    setPoseOffen(null)
  }

  return (
    <div className="flex flex-col gap-2">
      <Weiche<ShotsModellArt>
        label="Woher die Person kommt"
        value={shotsModellArt(block)}
        options={[
          [
            "blender",
            "Blender-Modell",
            "Blender rendert die Puppe je Shot, FLUX.2 Klein macht ein Foto daraus (Eingang „Modell“)",
          ],
          [
            "ki",
            "AI-Modell",
            "FLUX 3 Klein malt jeden Shot direkt – mit der KI-Person als Vorlage (Eingang „KI-Person“)",
          ],
        ]}
        disabled={disabled}
        onChange={(art) =>
          onPatch({
            shotsModell: art === "ki" ? "ki" : undefined,
            status: "idle",
            error: undefined,
          })
        }
      />
      {ki ? (
        <>
          {!eingaenge?.verbunden.kiperson ? (
            <span className="text-q-caption-sm-regular text-amber-300">
              Links an „KI-Person“ einen Baustein „KI-Bild“ der Art Person
              anschließen.
            </span>
          ) : !ein.person ? (
            <span className="text-q-caption-sm-regular text-amber-300">
              Die KI-Person hat noch kein Bild – dort zuerst „Bild erzeugen“.
            </span>
          ) : (
            <span className="text-q-caption-sm-regular text-q-text-tertiary">
              FLUX 3 Klein malt jeden Shot mit der KI-Person als Vorlage –
              Gegenstände mit @1, @2 … im Text nennen.
            </span>
          )}
          <Weiche<ShotsPoseArt>
            label="Woher die Pose kommt"
            value={shotsPoseArt(block)}
            options={[
              [
                "beschreiben",
                "Pose beschreiben",
                "Die Pose steht im Text des Shots",
              ],
              [
                "blender",
                "Blender-Pose",
                "Je Shot eine Pose aus der DAZ-Posen-Bibliothek – ihre Körperhaltung geht als Referenzbild mit",
              ],
            ]}
            disabled={disabled}
            onChange={(art) => {
              setPoseOffen(null)
              onPatch({ shotsPose: art === "blender" ? "blender" : undefined })
            }}
          />
        </>
      ) : null}
      {shots.map((text, i) => {
        const pose = mitPose ? (shotPosen[i] ?? null) : null
        const plan = ki ? shotPlan(text, pose?.bild, ein, max) : null
        return (
          <div key={i} className="flex flex-col gap-0.5">
            <PromptFeld
              value={text}
              onChange={(next) =>
                set(shots.map((s, j) => (j === i ? (next ?? "") : s)))
              }
              hilfe="shots"
              label={`Shot ${i + 1}`}
              placeholder={
                ki
                  ? "z. B. „Ganze Figur, lehnt am Fenster und hält @1 in der Hand“, „Porträt, lacht, Blick über die Schulter“"
                  : "z. B. „Closeup vom Knopf“, „Fernshot von schräg hinten“, „Porträt von unten, Gegenlicht“"
              }
              standardLeer={false}
              zeilen={3}
              disabled={disabled}
              hinweisImInfo
              zeigerHalten
              kopfEnde={
                shots.length > 1 ? (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => entfernen(i)}
                    title="Diesen Shot entfernen"
                    aria-label={`Shot ${i + 1} entfernen`}
                    className="flex size-5 items-center justify-center rounded text-q-text-tertiary hover:bg-white/10 hover:text-foreground disabled:opacity-40"
                  >
                    <X className="size-3" />
                  </button>
                ) : null
              }
            />
            {mitPose ? (
              <ShotPoseWahl
                pose={pose}
                posen={posen}
                offen={poseOffen === i}
                disabled={disabled}
                onOffen={() => setPoseOffen(poseOffen === i ? null : i)}
                onWahl={(p) => setPose(i, p)}
              />
            ) : null}
            {!text.trim() ? null : plan ? (
              <>
                {plan.refs.length ? (
                  <span
                    className="pl-1 text-[10px] leading-tight text-q-text-tertiary"
                    title="Diese Bilder bekommt FLUX 3 Klein für diesen Shot als Referenzbilder, in dieser Reihenfolge"
                  >
                    Referenzen: {plan.refs.map(shotRefName).join(" · ")}
                  </span>
                ) : null}
                {plan.weg.length ? (
                  <span className="pl-1 text-[10px] leading-tight text-amber-300">
                    FLUX 3 Klein nimmt höchstens {max} Bilder – weggelassen:{" "}
                    {plan.weg.map(shotRefName).join(", ")}
                  </span>
                ) : null}
                {plan.ohneBild.length ? (
                  <span className="pl-1 text-[10px] leading-tight text-amber-300">
                    {plan.ohneBild.map((n) => `@${n}`).join(", ")}:{" "}
                    {eingaenge?.verbunden.gegenstaende
                      ? `kein Bild – „Gegenstände“ gibt ${ein.gegenstaende.length === 1 ? "nur 1 Bild" : `nur ${ein.gegenstaende.length} Bilder`} weiter (die mit Stern)`
                      : "kein Baustein an „Gegenstände“ angeschlossen"}
                  </span>
                ) : null}
              </>
            ) : (
              <span
                className="pl-1 text-[10px] leading-tight text-q-text-tertiary"
                title="So stellt Blender die Kamera – Wörter wie Detail, Porträt, Hüfte, Fernshot, seitlich, von hinten, von oben, Gegenlicht ändern das"
              >
                Kamera: {shotLabel(shotFromText(text))}
              </span>
            )}
          </div>
        )
      })}
      <button
        type="button"
        disabled={disabled || shots.length >= 24}
        onClick={() => set([...shots, ""])}
        title="Noch einen Shot"
        className="flex h-7 items-center justify-center gap-1 rounded-lg border border-dashed border-white/15 text-[11px] text-q-text-secondary hover:border-primary/60 hover:text-foreground disabled:opacity-40"
      >
        <Plus className="size-3.5" />
        Shot
      </button>
      {/* both only for the Blender render – grey with „AI-Modell“ */}
      <div
        className={cn("flex flex-col gap-2", ki && "opacity-40")}
        title={ki ? "Nur bei „Blender-Modell“" : undefined}
      >
        <SliderRow
          title="Prompt-Treue"
          value={treue}
          shown={TREUE_NAME[naeheOfTreue(treue)]}
          hint="Wie frei die KI den Text umsetzt: links bleibt sie genau beim Render (Pose, Ausschnitt), rechts setzt sie Pose und Ausdruck aus dem Text freier um – Gesicht und Kleidung kommen weiter vom Modell."
          left="beim Render"
          right="frei nach Text"
          disabled={disabled || ki}
          onChange={(value) => onPatch({ treue: value })}
        />
        <SliderRow
          title="Fotorealismus"
          value={realismus}
          shown={krea ? `Krea 2 · ${krea}` : "aus"}
          hint="Ein zweiter Durchgang mit Krea 2, der Haut, Haare und Stoff echter macht – wichtig, wenn das Modell grob (low poly) ist. Stärker = realistischer, weicht aber etwas mehr ab."
          left="aus"
          right="stark"
          disabled={disabled || ki}
          onChange={(value) => onPatch({ realismus: value })}
        />
      </div>
    </div>
  )
}

type Room = { name: string; titel: string; url: string }

const COLORS = [
  ["#ffffff", "Weiß"],
  ["#e9e6e1", "Hellgrau"],
  ["#d8cbb8", "Beige"],
  ["#1c1c1e", "Schwarz"],
] as const

/**
 * Baustein „Raum“: an example room or an own picture (dropped in `drop`; then the examples go) –
 * or the tile „Einfarbig“ under the examples (Hendrik 21.11.2026, instead of the switch „Raum |
 * Einfarbig“): a plain colour, white unless chosen (`raumAus`).
 */
export function RoomInput({
  block,
  disabled,
  onPatch,
  drop,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
  /** the studio's own picture drop, holding the own room picture */
  drop: ReactNode
}) {
  const [rooms, setRooms] = useState<Room[] | null>(null)
  useEffect(() => {
    let live = true
    listRooms()
      .then((answer) => {
        const list = (answer as { raeume?: Room[] } | null)?.raeume
        if (live) setRooms(Array.isArray(list) ? list : [])
      })
      .catch(() => live && setRooms([]))
    return () => {
      live = false
    }
  }, [])
  const off = !!block.raumAus
  const own = !!block.image && !block.raumBeispiel
  const farbe = block.farbe ?? "#ffffff"
  // a colour chosen while „Einfarbig“ is not on switches it on
  const einfarbig = (patch: Partial<FlowBlock> = {}) =>
    onPatch({ raumAus: true, ...patch, status: "idle", error: undefined })

  return (
    <div className="flex flex-col gap-2">
      {/* the own picture – faint while „Einfarbig“ is chosen; dropping one turns the room on */}
      <div className={cn("transition-opacity", off && own && "opacity-50")}>
        {drop}
      </div>
      {off && own ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() =>
            onPatch({ raumAus: false, status: "idle", error: undefined })
          }
          className="self-start rounded-md border border-white/15 px-2 py-1 text-[11px] text-foreground hover:border-primary/60 disabled:opacity-50"
        >
          Eigenes Bild statt einfarbig
        </button>
      ) : null}
      {own ? null : (
        <div className="grid grid-cols-4 gap-1">
          {(rooms ?? []).slice(0, 4).map((room) => {
            const chosen = !off && block.raumBeispiel === room.name
            return (
              <button
                key={room.name}
                type="button"
                disabled={disabled}
                onClick={() =>
                  onPatch({
                    image: room.url,
                    raumBeispiel: room.name,
                    raumAus: false,
                    status: "idle",
                    error: undefined,
                  })
                }
                title={room.titel}
                aria-label={`Beispiel-Raum ${room.titel}`}
                aria-pressed={chosen}
                className={cn(
                  "relative aspect-square overflow-hidden rounded-md border-2 disabled:opacity-50",
                  chosen ? "border-primary" : "border-transparent"
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- the bridge's own files */}
                <img src={room.url} alt="" className="size-full object-cover" />
                {chosen ? (
                  <span className="absolute top-0.5 right-0.5 flex size-3.5 items-center justify-center rounded-full bg-primary">
                    <Check className="size-2.5 text-black" />
                  </span>
                ) : null}
              </button>
            )
          })}
          {rooms && !rooms.length ? (
            <span className="col-span-4 text-q-caption-sm-regular text-q-text-tertiary">
              Keine Beispiel-Räume in ~/ki-studio/werkstatt-raeume.
            </span>
          ) : null}
        </div>
      )}

      {/* „Einfarbig“: a tile of its own under the examples, the colours in it once chosen */}
      <div
        className={cn(
          "flex flex-col gap-1.5 rounded-md border-2 p-1.5 transition-colors",
          off ? "border-primary bg-primary/[0.06]" : "border-white/10"
        )}
      >
        <button
          type="button"
          disabled={disabled}
          aria-pressed={off}
          onClick={() => einfarbig()}
          title="Kein Raum – die Figur steht vor einer einfarbigen Fläche"
          className="flex items-center gap-2 text-left disabled:opacity-50"
        >
          <span
            className="size-6 shrink-0 rounded border border-white/20"
            style={{ background: farbe }}
          />
          <span className="min-w-0 flex-1 text-[12px] font-semibold text-foreground">
            Einfarbig
          </span>
          {off ? (
            <span className="flex size-3.5 items-center justify-center rounded-full bg-primary">
              <Check className="size-2.5 text-black" />
            </span>
          ) : null}
        </button>
        {off ? (
          <>
            <div className="flex gap-1.5">
              {COLORS.map(([hex, name]) => (
                <button
                  key={hex}
                  type="button"
                  disabled={disabled}
                  onClick={() => einfarbig({ farbe: hex })}
                  title={name}
                  aria-label={name}
                  aria-pressed={farbe === hex}
                  className={cn(
                    "flex size-8 items-center justify-center rounded-md border",
                    farbe === hex ? "border-primary" : "border-white/15"
                  )}
                  style={{ background: hex }}
                >
                  {farbe === hex ? (
                    <Check
                      className={cn(
                        "size-3.5",
                        hex === "#1c1c1e" ? "text-white" : "text-black"
                      )}
                    />
                  ) : null}
                </button>
              ))}
              <label
                title="Eigene Farbe"
                className="relative flex size-8 cursor-pointer items-center justify-center rounded-md border border-dashed border-white/20 text-[10px] text-q-text-secondary"
              >
                <input
                  type="color"
                  value={farbe}
                  disabled={disabled}
                  onChange={(event) => einfarbig({ farbe: event.target.value })}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
                <Plus className="size-3" />
              </label>
            </div>
            <span className="text-q-caption-sm-regular text-q-text-tertiary">
              Die Figur steht vor einer einfarbigen Fläche ({farbe}).
            </span>
          </>
        ) : null}
      </div>
      {own || off ? null : (
        <span className="text-q-caption-sm-regular text-q-text-tertiary">
          Beispiel anklicken, „Einfarbig“ wählen – oder ein eigenes Bild
          hineinziehen.
        </span>
      )}
    </div>
  )
}
