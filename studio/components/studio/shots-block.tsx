"use client"

/**
 * Leinwand-Baustein „Shots“ (AI Studio): mehrere Aufnahmen einer Figur in einem Raum – Liste der Shots
 * (ShotsEditor), Schalter Blender/AI (ShotsModellSchalter), KI-Wahl (ShotsKiSchalter), Raum (RoomInput).
 * Die Planung der Shots aus Text: lib/studio/shots-ki.ts.
 */

import { useEffect, useState } from "react"
import type { ReactNode } from "react"
import {
  Check,
  ChevronDown,
  PersonStanding,
  Plus,
  Smile,
  X,
} from "lucide-react"

import { listDazPoses, listRooms } from "@/generation/actions"
import {
  KI_WAHL,
  naeheOfTreue,
  shotFromText,
  shotLabel,
} from "@/lib/studio/fashion-flow"
import type { FlowBlock, ModelChoice } from "@/lib/studio/fashion-flow"
import { useEigenePosen } from "@/lib/studio/posen-namen"
import {
  SHOTS_POSEN_FIGUR,
  shotPlan,
  shotRefName,
  shotsFigur,
  shotsKette,
  shotsKi,
  shotsKiHinweis,
  shotsKiMax,
  shotsKiCfg,
  shotsKreaStaerke,
  shotsModell,
  shotsModellArt,
  shotsPoseArt,
} from "@/lib/studio/shots-ki"
import { kiWertPatch, kiWerteVon } from "@/lib/studio/modell-werte"
import type {
  ShotPose,
  ShotsKiEingaenge,
  ShotsModellArt,
  ShotsPoseArt,
} from "@/lib/studio/shots-ki"
import { cn } from "@/lib/utils"
import { ZonenRegler, zonenFarbe } from "@/components/studio/zonen-regler"
import type { ReglerZone } from "@/components/studio/zonen-regler"
import { BLENDER_ORANGE } from "@/components/studio/licht-stufen-block"
import { PromptFeld } from "@/components/studio/prompt-feld"
import type { AtVorschlag } from "@/components/studio/prompt-feld"
import { kiBildKurzname } from "@/lib/studio/ki-bild"
import { ModellEinstellungen } from "@/components/studio/modell-einstellungen"
import {
  MimikWahl,
  PosenWahl,
  isDazPosen,
  mimikGruppe,
  poseTitel,
  standardPose,
  useMimikAlsPosen,
  useMimikName,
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

/** Prompt-Treue and Fotorealismus (Runde 6, Hendrik 26.11.2026): the shared ZonenRegler like
    „Realismus der Figur“ in the Lichtstudio – coloured areas, glowing knob, the words under it. */
function SliderRow({
  title,
  value,
  shown,
  hint,
  zonen,
  grenzen,
  aus,
  disabled,
  onChange,
}: {
  title: string
  value: number
  shown: string
  hint: string
  zonen: ReglerZone[]
  grenzen?: number[]
  /** does nothing right now: grey */
  aus: boolean
  disabled: boolean
  onChange: (value: number) => void
}) {
  return (
    <div className="flex flex-col" title={hint}>
      <span className="flex items-baseline justify-between text-[12.5px] leading-tight">
        <span className="font-semibold text-zinc-200">{title}</span>
        <span
          className="font-bold"
          style={{
            color: aus
              ? "var(--color-zinc-500)"
              : zonenFarbe(value, zonen, grenzen),
          }}
        >
          {shown}
        </span>
      </span>
      <ZonenRegler
        label={title}
        stelle={value}
        zonen={zonen}
        grenzen={grenzen}
        aus={aus}
        disabled={disabled}
        textKlasse="text-[11px]"
        onStelle={onChange}
      />
    </div>
  )
}

/** the colours of the Shots' sliders */
const LOCKER_BLAU = "#38bdf8"
const PRIMAER = "var(--color-primary)"
/** Prompt-Treue with „AI“: the thirds of shotsKiCfg – CFG 1 up to the middle, then 1,5 and 2 */
const TREUE_KI_ZONEN: ReglerZone[] = [
  { text: "locker", farbe: LOCKER_BLAU },
  { text: "genauer", farbe: "#2dd4bf", staerke: 22 },
  { text: "streng nach Text", farbe: PRIMAER, staerke: 20 },
]
const TREUE_KI_GRENZEN = [0.5, 0.75]
/** Prompt-Treue with „Blender“: the four steps of naeheOfTreue */
const TREUE_ZONEN: ReglerZone[] = [
  { text: "beim Render", farbe: BLENDER_ORANGE },
  { text: "nah", farbe: "#facc15", staerke: 20 },
  { text: "locker", farbe: "#a3e635", staerke: 20 },
  { text: "frei nach Text", farbe: PRIMAER, staerke: 20 },
]
/** Fotorealismus: from the render (orange) to the photo (green) */
const REAL_ZONEN = (links: string): ReglerZone[] => [
  { text: links, farbe: BLENDER_ORANGE },
  { text: "mittel", farbe: "#facc15", staerke: 20 },
  { text: "stark", farbe: PRIMAER, staerke: 20 },
]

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

/** Shots, input „Modell“ (Hendrik 22.11.2026, Runde 3): the switch „Blender | AI“ right of the input's
    name – no ball any more: a bubble behind the chosen word, the text white; orange behind „Blender“
    (the orange connector takes the Blender-Modell), pushed over to „AI“ it turns green (the green
    connector takes the KI-Person). Both halves equally wide, the words in their middle. */
export function ShotsModellSchalter({
  block,
  disabled,
  onPatch,
  hoch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
  /** Runde 5b V4: „Blender“ over „AI“, each half level with its connector (18 px apart) */
  hoch?: boolean
}) {
  const art = shotsModellArt(block)
  const wahl: [ShotsModellArt, string, string][] = [
    [
      "blender",
      "Blender",
      "Blender rendert die Puppe je Shot, die KI macht ein Foto daraus – am orangen Anschluss von „Modell“ hängt das Blender-Modell",
    ],
    [
      "ki",
      "AI",
      "Die KI malt jeden Shot direkt – am grünen Anschluss von „Modell“ hängt die Person (Personen-Baustein oder KI-Bild der Art Person)",
    ],
  ]
  return (
    <div
      role="radiogroup"
      aria-label="Woher die Person kommt"
      className={cn(
        "relative grid shrink-0 rounded-md border border-white/15 bg-black/70 p-0.5",
        // Runde 5c W1: 34 px – it stays below the header, the halves still by their connectors
        hoch ? "h-[34px] w-16 grid-rows-2" : "h-6 w-36 grid-cols-2",
        disabled && "opacity-50"
      )}
    >
      {/* the bubble slides to the chosen half and changes its colour on the way */}
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute rounded-[5px] transition-[transform,background-color,box-shadow] duration-300 ease-out motion-reduce:transition-none",
          hoch
            ? "inset-x-0.5 top-0.5 h-[calc(50%-2px)]"
            : "inset-y-0.5 left-0.5 w-[calc(50%-2px)]",
          art === "ki"
            ? cn(
                hoch ? "translate-y-full" : "translate-x-full",
                "bg-primary shadow-[0_0_10px_-1px_var(--primary)]"
              )
            : "translate-0 bg-[#e87d0d] shadow-[0_0_10px_-1px_#e87d0d]"
        )}
      />
      {wahl.map(([id, name, hint]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={art === id}
          disabled={disabled}
          title={hint}
          onClick={() =>
            art !== id &&
            onPatch({
              shotsModell: id === "ki" ? "ki" : undefined,
              status: "idle",
              error: undefined,
            })
          }
          className={cn(
            "relative text-center text-[11.5px] leading-none whitespace-nowrap transition-colors duration-300",
            // Runde 5c W1: „AI“ black on the green bubble – easy to read
            art === id
              ? id === "ki"
                ? "font-bold text-black"
                : "font-bold text-white"
              : "font-semibold text-q-text-tertiary hover:text-foreground"
          )}
        >
          {name}
        </button>
      ))}
    </div>
  )
}

/** Runde 3 (Hendrik 22.11.2026): the picture model in the middle of the Shots' header, like the
    Lichtstudio – FLUX.2 Klein | FLUX 3 Klein | Krea 2 (the green bubble slides under the chosen one).
    With „AI“ FLUX.2 Klein is hidden (it takes no Referenzbilder). What each does: shotsKiHinweis. */
export function ShotsKiSchalter({
  block,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const art = shotsModellArt(block)
  const ki = shotsKi(block)
  // Hendrik 26.11.2026: bei „AI“ ist FLUX.2 Klein ganz ausgeblendet (es nimmt keine Referenzbilder)
  const wahl = KI_WAHL.filter(([k]) => !(art === "ki" && k === "flux2"))
  const stelle = Math.max(
    0,
    wahl.findIndex(([k]) => k === ki)
  )
  return (
    // the header moves the block: the switch only switches
    <div
      role="radiogroup"
      aria-label="Bildmodell der Shots"
      className={cn(
        "relative z-10 grid w-full max-w-[480px] min-w-0 rounded-lg border border-white/15 bg-white/[0.06] p-0.5",
        disabled && "opacity-50"
      )}
      style={{ gridTemplateColumns: `repeat(${wahl.length}, minmax(0, 1fr))` }}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <span
        aria-hidden
        style={{
          width: `calc((100% - 4px) / ${wahl.length})`,
          transform: `translateX(${stelle * 100}%)`,
        }}
        className="absolute inset-y-0.5 left-0.5 rounded-md bg-primary shadow transition-transform duration-300 ease-out motion-reduce:transition-none"
      />
      {wahl.map(([k, text]) => {
        return (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={ki === k}
            disabled={disabled}
            onClick={() =>
              ki !== k &&
              onPatch({
                shotsKi: k === "flux" ? undefined : k,
                status: "idle",
                error: undefined,
              })
            }
            title={shotsKiHinweis(art, k)}
            className={cn(
              "relative h-6 min-w-0 truncate px-1.5 text-[12.5px] font-bold whitespace-nowrap transition-colors duration-300 disabled:cursor-default",
              ki === k
                ? "text-black"
                : "text-q-text-secondary hover:text-foreground"
            )}
          >
            {text}
          </button>
        )
      })}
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
  /** the Blender-Modell at „Modell“: its figure decides which poses and faces there are */
  modell?: ModelChoice
}

/** Orange like Blender: on = the Shots take it over. */
function Uebernehmen({
  an,
  disabled,
  label,
  onChange,
}: {
  an: boolean
  disabled: boolean
  label: string
  onChange: (an: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={an}
      aria-label={`${label} übernehmen`}
      title={
        an
          ? `${label} wird übernommen – klicken: nicht übernehmen`
          : `${label} wird nicht übernommen – klicken: übernehmen`
      }
      disabled={disabled}
      onClick={() => onChange(!an)}
      className="flex shrink-0 items-center gap-2 disabled:opacity-40"
    >
      {/* Runde 3 (Hendrik 22.11.2026): word and switch bolder and bigger */}
      <span
        className={cn(
          "text-[12px] font-bold",
          an ? "text-[#f5a85a]" : "text-q-text-secondary"
        )}
      >
        übernehmen
      </span>
      <span
        className={cn(
          "relative h-5 w-9 rounded-full transition-colors",
          an ? "bg-[#e87d0d]" : "bg-white/20"
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow transition-transform",
            an && "translate-x-4"
          )}
        />
      </span>
    </button>
  )
}

/**
 * Punkt 23 (Hendrik 22.11.2026): Pose und Gesichtsausdruck der Blender-Figur als eigene Eingänge der
 * Shots – im AI Studio nicht mehr am Blender-Modell. Je mit dem Schalter „übernehmen“; welche es gibt,
 * sagt die Figur: eine DAZ-Figur (z. B. die Professorin) hat ihre Posen und Ausdrücke, ein Modell mit
 * Auto-Rig Pro nur „Arme locker“, sonst „nicht verfügbar“ (z. B. Prof. Ballkleid).
 */
function ShotsFigurEingaenge({
  block,
  modell,
  disabled,
  onPatch,
}: {
  block: FlowBlock
  modell: ModelChoice | undefined
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
}) {
  const figur = shotsFigur(block, modell)
  const daz = modell?.pruefung?.daz ?? null
  const [posenRoh, setPosenRoh] = useState<DazPose[]>([])
  const [geladenFuer, setGeladenFuer] = useState<string | null>(null)
  useEffect(() => {
    if (!daz || geladenFuer === daz) return
    let live = true
    listDazPoses(daz)
      .then((answer) => {
        if (live && isDazPosen(answer)) {
          setPosenRoh(answer.posen)
          setGeladenFuer(daz)
        }
      })
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [daz, geladenFuer])
  const posen = useEigenePosen(daz && geladenFuer === daz ? posenRoh : [])
  const mimikPosen = useMimikAlsPosen()
  const mimikName = useMimikName(figur.mimik.mimik)
  const [offen, setOffen] = useState<"pose" | "mimik" | null>(null)
  const [posenGruppe, setPosenGruppe] = useState<string | null>(null)
  const [mimikWahl, setMimikWahl] = useState<string | null>(null)
  const patch = (p: Partial<FlowBlock>) =>
    onPatch({ ...p, status: "idle", error: undefined })
  const poseAn = figur.poseMoeglich && figur.pose.an
  const mimikAn = figur.mimikMoeglich && figur.mimik.an
  const gewaehltePose = posen.find((p) => p.pfad === figur.pose.dazPose)
  const poseInfo = !modell?.pruefung
    ? "kein Blender-Modell angeschlossen"
    : !figur.poseMoeglich
      ? "nicht verfügbar – diese Figur hat keine Posen"
      : !poseAn
        ? "nicht übernommen – Grundhaltung"
        : figur.daz
          ? gewaehltePose
            ? poseTitel(gewaehltePose, posen)
            : figur.pose.dazPose
              ? "Pose gewählt"
              : "Grundhaltung"
          : "Arme locker"
  const mimikInfo = !modell?.pruefung
    ? "kein Blender-Modell angeschlossen"
    : !figur.mimikMoeglich
      ? "nicht verfügbar – nur bei DAZ-Figuren"
      : !mimikAn
        ? "nicht übernommen – eigenes Gesicht"
        : (mimikName ?? "Ausdruck gewählt")
  const zeile = (
    id: "pose" | "mimik",
    Icon: typeof PersonStanding,
    label: string,
    info: string,
    an: boolean,
    moeglich: boolean,
    waehlbar: boolean,
    onChange: (an: boolean) => void
  ) => (
    <div className="flex min-h-9 items-center gap-2">
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-md",
          an ? "bg-[#e87d0d]/20 text-[#f0a050]" : "bg-black/30 text-q-text-tertiary"
        )}
      >
        <Icon className="size-[18px]" />
      </span>
      <button
        type="button"
        disabled={disabled || !waehlbar}
        onClick={() => setOffen(offen === id ? null : id)}
        aria-expanded={offen === id}
        title={waehlbar ? `${label} wählen` : undefined}
        className="flex min-w-0 flex-1 flex-col items-start text-left disabled:cursor-default"
      >
        {/* Runde 3 (Hendrik 22.11.2026): bolder, the arrow in a small box so it is easy to see */}
        <span className="flex items-center gap-1.5 text-[13.5px] leading-tight font-extrabold text-white">
          {label}
          {waehlbar ? (
            <span
              className={cn(
                "flex size-5 items-center justify-center rounded-md border transition-colors",
                offen === id
                  ? "border-[#e87d0d] bg-[#e87d0d]/25 text-white"
                  : "border-white/25 bg-white/10 text-white"
              )}
            >
              <ChevronDown
                strokeWidth={3}
                className={cn(
                  "size-3.5 transition-transform",
                  offen === id && "rotate-180"
                )}
              />
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            "max-w-full truncate text-[11.5px] leading-tight font-medium",
            moeglich ? "text-q-text-secondary" : "text-q-text-tertiary"
          )}
        >
          {info}
        </span>
      </button>
      <Uebernehmen
        an={an}
        label={label}
        disabled={disabled || !moeglich}
        onChange={onChange}
      />
    </div>
  )
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-[#e87d0d]/35 bg-[#e87d0d]/[0.04] p-1.5">
      {zeile(
        "pose",
        PersonStanding,
        "Pose",
        poseInfo,
        poseAn,
        figur.poseMoeglich,
        poseAn && figur.daz,
        (an) => {
          if (!an && offen === "pose") setOffen(null)
          patch({
            shotsFigurPose: {
              ...figur.pose,
              an,
              ...(an && figur.daz && !figur.pose.dazPose
                ? { dazPose: standardPose(posen) }
                : {}),
              ...(an && !figur.daz ? { locker: true } : {}),
            },
          })
        }
      )}
      {offen === "pose" && poseAn && figur.daz ? (
        <PosenWahl
          posen={posen}
          gewaehlt={figur.pose.dazPose}
          gruppe={
            posenGruppe ?? gewaehltePose?.gruppe ?? posen[0]?.gruppe ?? ""
          }
          disabled={disabled}
          onGruppe={setPosenGruppe}
          onWahl={(pfad) =>
            patch({ shotsFigurPose: { ...figur.pose, an: true, dazPose: pfad } })
          }
        />
      ) : null}
      {zeile(
        "mimik",
        Smile,
        "Gesichtsausdruck",
        mimikInfo,
        mimikAn,
        figur.mimikMoeglich,
        mimikAn,
        (an) => {
          if (!an && offen === "mimik") setOffen(null)
          patch({
            shotsFigurMimik: {
              ...figur.mimik,
              an,
              ...(an && !figur.mimik.mimik ? { mimik: "neutral" } : {}),
            },
          })
        }
      )}
      {offen === "mimik" && mimikAn ? (
        // Runde 3 (22.11.2026): the shared face choice – „Flirt Set | nur Augen | nur Mund“, eyes and
        // mouth combined
        <MimikWahl
          klein
          gewaehlt={figur.mimik.mimik}
          gruppe={mimikGruppe(mimikPosen, figur.mimik.mimik, mimikWahl)}
          disabled={disabled}
          onGruppe={setMimikWahl}
          onWahl={(mimik) =>
            patch({ shotsFigurMimik: { ...figur.mimik, an: true, mimik } })
          }
        />
      ) : null}
    </div>
  )
}

/**
 * Baustein „Shots“: one text field per picture, "+" adds one. Under each field what the camera
 * will do (read from the words), under all of them the two sliders and all settings of the picture
 * model (Hendrik 22.11.2026).
 *
 * The switch „Blender | AI“ sits in the input „Modell“ (ShotsModellSchalter, lib/studio/shots-ki.ts), the
 * picture model in the header (ShotsKiSchalter, Runde 3):
 * with „AI“ FLUX 3 Klein paints each shot from the KI-Person – under each field then which
 * Referenzbilder go along (and which do not fit), the sliders are grey; a second switch „Pose
 * beschreiben | Blender-Pose“ gives each shot a DAZ pose, a third lets the shots build on shot 1.
 */
export function ShotsEditor({
  block,
  disabled,
  onPatch,
  eingaenge,
  onPersonAnlegen,
}: {
  block: FlowBlock
  disabled: boolean
  onPatch: (patch: Partial<FlowBlock>) => void
  eingaenge?: ShotsEingaenge
  /** Runde 3: puts a Personen-Baustein („Beschreiben | Eigene Bilder“) left of the block and links it
      to the green connector of „Modell“ */
  onPersonAnlegen?: () => void
}) {
  const shots = block.shots ?? SHOTS_START
  const treue = block.treue ?? 0.35
  const realismus = block.realismus ?? 0.3
  const krea = shotsKreaStaerke(block)
  const ki = shotsModellArt(block) === "ki"
  const mitPose = ki && shotsPoseArt(block) === "blender"
  const posen = useShotPosen(mitPose)
  // the shot whose poses are open (one at a time)
  const [poseOffen, setPoseOffen] = useState<number | null>(null)
  const shotPosen = block.shotPosen ?? []
  const ein: ShotsKiEingaenge = eingaenge ?? { gegenstaende: [] }
  // the @ menu in the shot fields: the Gegenstände that arrive, @1, @2 … with a short name
  const atVorschlaege: AtVorschlag[] = ein.gegenstaende.map((bild, k) => ({
    nummer: k + 1,
    name: kiBildKurzname(ein.gegenstandNamen?.[k], k + 1, bild),
    bild,
  }))
  const max = shotsKiMax()
  const kette = shotsKette(block)
  // the first shot with words: the scene for every later one
  const ersterShot = shots.findIndex((t) => t.trim())
  const sm = shotsModell(block)
  // Runde 3: which slider does something with the model chosen at the top
  // Runde 6: with „AI“ it sets how strictly FLUX 3 Klein follows the words (CFG, shotsKiCfg)
  const treueWirkt = ki || sm.ki !== "krea"
  const realWirkt = !ki || sm.ki === "krea"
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
      {ki ? null : (
        // Punkt 23: pose and face of the Blender figure are the Shots' own inputs here
        <ShotsFigurEingaenge
          block={block}
          modell={eingaenge?.modell}
          disabled={disabled}
          onPatch={onPatch}
        />
      )}
      {ki ? (
        <>
          {!eingaenge?.verbunden.kiperson ? (
            <div className="flex flex-col gap-1.5 rounded-lg border border-primary/30 bg-primary/[0.05] p-2">
              <span className="text-q-caption-sm-regular text-amber-300">
                An den grünen Anschluss von „Modell“ gehört die Person: ein
                Personen-Baustein (beschreiben oder eigene Bilder) – oder ein
                „KI-Bild“ der Art Person.
              </span>
              {onPersonAnlegen ? (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={onPersonAnlegen}
                  title="Legt links einen Baustein „Person“ an – oben der Schalter „Beschreiben | Eigene Bilder“ wie bei „Andere Kleidung“ – und verbindet ihn mit dem grünen Anschluss"
                  className="flex h-7 items-center justify-center gap-1.5 self-start rounded-md border border-primary/60 px-2.5 text-[12px] font-semibold text-foreground hover:bg-primary/15 disabled:opacity-50"
                >
                  <Plus className="size-3.5" />
                  Personen-Baustein anlegen
                </button>
              ) : null}
            </div>
          ) : !ein.person ? (
            <span className="text-q-caption-sm-regular text-amber-300">
              Die Person hat noch kein Bild – dort beschreiben und „Generate“
              klicken oder eigene Bilder hineinziehen.
            </span>
          ) : (
            <span className="text-q-caption-sm-regular text-q-text-tertiary">
              {sm.titel} malt jeden Shot mit der Person als Vorlage
              {sm.ki === "krea" ? ", Krea 2 macht ihn danach fotorealistisch" : ""}{" "}
              – Gegenstände mit @1, @2 … im Text nennen.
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
          {/* Hendrik 22.11.2026: the shots build on each other – shot 1 keeps the scene */}
          <button
            type="button"
            role="switch"
            aria-checked={kette}
            disabled={disabled}
            onClick={() =>
              onPatch({ shotsKette: kette ? false : undefined })
            }
            title="An: das Bild von Shot 1 geht bei jedem weiteren Shot als Referenzbild mit – derselbe Ort, dasselbe Licht, dieselbe Person, nur Ausschnitt und Kamera ändern sich (z. B. Shot 1 nah, Shot 2 weiter weg). Es belegt einen der Plätze für Referenzbilder."
            className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/20 px-2 py-1 text-left disabled:opacity-50"
          >
            <span
              className={cn(
                "relative h-4 w-7 shrink-0 rounded-full transition-colors",
                kette ? "bg-primary" : "bg-white/15"
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 size-3 rounded-full bg-white shadow transition-transform",
                  kette && "translate-x-3"
                )}
              />
            </span>
            <span className="min-w-0 flex-1 text-[11px] leading-tight">
              <span className="font-semibold text-foreground">
                Shots bauen aufeinander auf
              </span>
              <span className="block text-q-text-tertiary">
                Shot 1 hält die Szene für alle weiteren
              </span>
            </span>
          </button>
        </>
      ) : null}
      {shots.map((text, i) => {
        const pose = mitPose ? (shotPosen[i] ?? null) : null
        const plan = ki
          ? shotPlan(
              text,
              pose?.bild,
              ein,
              max,
              // a stand-in: shot 1's picture comes only while it runs
              kette && ersterShot >= 0 && i > ersterShot ? "shot-1" : undefined
            )
          : null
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
              atVorschlaege={ki ? atVorschlaege : undefined}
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
      {/* „Prompt-Treue“ only where FLUX makes the photo from the render, „Fotorealismus“ wherever
          Krea 2 paints (Runde 3: by the model chosen at the top) – grey where they do nothing */}
      <div
        className={cn("flex flex-col gap-2", !treueWirkt && "opacity-40")}
        title={treueWirkt ? undefined : "Bei „Blender“ nur mit FLUX.2 Klein oder FLUX 3 Klein"}
      >
        <SliderRow
          title="Prompt-Treue"
          value={treue}
          shown={
            ki
              ? `CFG ${String(shotsKiCfg(block)).replace(".", ",")}`
              : TREUE_NAME[naeheOfTreue(treue)]
          }
          hint={
            ki
              ? "Wie streng FLUX 3 Klein dem Text folgt (CFG): bis zur Mitte wie bisher (1), weiter rechts 1,5 und 2 – setzt Ausschnitt und Kamera genauer um, braucht aber etwa doppelt so lange. Eine von Hand gesetzte CFG gilt vor."
              : "Wie frei die KI den Text umsetzt: links bleibt sie genau beim Render (Pose, Ausschnitt), rechts setzt sie Pose und Ausdruck aus dem Text freier um – Gesicht und Kleidung kommen weiter vom Modell."
          }
          zonen={ki ? TREUE_KI_ZONEN : TREUE_ZONEN}
          grenzen={ki ? TREUE_KI_GRENZEN : undefined}
          aus={!treueWirkt}
          disabled={disabled || !treueWirkt}
          onChange={(value) => onPatch({ treue: value })}
        />
      </div>
      <div
        className={cn("flex flex-col gap-2", !realWirkt && "opacity-40")}
        title={realWirkt ? undefined : "Bei „AI“ nur mit Krea 2 (oben wählen)"}
      >
        <SliderRow
          title="Fotorealismus"
          value={realismus}
          shown={krea ? `Krea 2 · ${krea}` : "aus"}
          hint={
            sm.ki === "krea"
              ? ki
                ? "Wie stark Krea 2 den Shot von FLUX 3 Klein danach fotorealistisch übermalt: Haut, Haare, Stoff und Licht. Stärker = echter, weicht aber mehr ab."
                : "Wie frei Krea 2 jeden Blender-Render als Foto neu malt: links nah am Render, rechts freier und fotorealistischer – ohne Blender-Look."
              : "Ein zweiter Durchgang mit Krea 2, der Haut, Haare und Stoff echter macht – wichtig, wenn das Modell grob (low poly) ist. Stärker = realistischer, weicht aber etwas mehr ab."
          }
          zonen={REAL_ZONEN(sm.ki === "krea" ? "leicht" : "aus")}
          aus={!realWirkt || !krea}
          disabled={disabled || !realWirkt}
          onChange={(value) => onPatch({ realismus: value })}
        />
      </div>
      {/* Hendrik 22.11.2026: everything the model of the switches can, under each other */}
      <ModellEinstellungen
        titel={sm.titel}
        model={sm.model}
        felder={sm.felder}
        ausser={sm.ausser}
        standard={sm.standard}
        werte={kiWerteVon(block, sm.schluessel)}
        hinweis={
          ki
            ? `Malt jeden Shot – Format und Größe gelten für alle Shots.${sm.ki === "krea" ? " Krea 2 übermalt danach mit seinem Standard." : ""}`
            : sm.ki === "krea"
              ? "Malt jeden Blender-Render als Foto neu – die Stärke kommt aus „Fotorealismus“."
              : `Macht aus jedem Blender-Render ein Foto – die Nähe kommt aus „Prompt-Treue“.`
        }
        disabled={disabled}
        onChange={(key, wert) =>
          onPatch(kiWertPatch(block, sm.schluessel, key, wert))
        }
        onZuruecksetzen={() => {
          const alle = { ...block.kiWerte }
          delete alle[sm.schluessel]
          onPatch({ kiWerte: Object.keys(alle).length ? alle : undefined })
        }}
      />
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
        // Hendrik 22.11.2026: bigger – two examples per row, with their names
        <div className="grid grid-cols-2 gap-1.5">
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
                  "relative aspect-[16/9] overflow-hidden rounded-md border-2 disabled:opacity-50",
                  chosen ? "border-primary" : "border-transparent"
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- the bridge's own files */}
                <img src={room.url} alt="" className="size-full object-cover" />
                <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-1.5 pt-3 pb-0.5 text-left text-[10px] font-semibold text-white">
                  {room.titel}
                </span>
                {chosen ? (
                  <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary">
                    <Check className="size-3 text-black" />
                  </span>
                ) : null}
              </button>
            )
          })}
          {rooms && !rooms.length ? (
            <span className="col-span-2 text-q-caption-sm-regular text-q-text-tertiary">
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
