"use client"

import { useEffect } from "react"
import { create } from "zustand"

import { cn } from "@/lib/utils"

/**
 * HDRI environment (Hendrik 21.11.2026): one of Hendrik's HDRI panoramas as natural light around the
 * figure – in Blender the world. The list comes from the Goldener-Workflow route (`?hdri=1`, the
 * .hdr/.exr under Runtime/Textures of the DAZ library), the pictures from
 * blender/daz/hdri_vorschau.py. Used by the Blender Studio (Beleuchtung) and the Tutorial Licht.
 */
export type HdriEintrag = {
  id: string
  name: string
  paket: string
  /** path under the DAZ library – Blender looks the file up itself */
  datei: string
  bild?: string
}

export type HdriWert = {
  /** the chosen HDRI (its `datei`) – null: none, only the studio light */
  hdri: string | null
  /** strength as a factor, 1 = as the HDRI is */
  staerke: number
  /** turn in degrees, 0–360 */
  drehung: number
  /** Tutorial Licht: no grey wall, the HDRI shows behind the figure */
  hintergrund?: boolean
}

export const HDRI_STANDARD: HdriWert = { hdri: null, staerke: 1, drehung: 0 }

const useHdriListe = create<{
  liste: HdriEintrag[] | null
  fehler: string
  laden: () => void
}>((set, get) => ({
  liste: null,
  fehler: "",
  laden: () => {
    if (get().liste) return
    void fetch("/api/goldener-workflow?hdri=1")
      .then((r) => r.json())
      .then((d: { hdri?: HdriEintrag[] }) =>
        set({ liste: d.hdri ?? [], fehler: "" })
      )
      .catch(() =>
        set({ liste: [], fehler: "Die HDRI-Liste ließ sich nicht lesen." })
      )
  },
}))

export function useHdris() {
  const liste = useHdriListe((s) => s.liste)
  const fehler = useHdriListe((s) => s.fehler)
  const laden = useHdriListe((s) => s.laden)
  useEffect(() => laden(), [laden])
  return { liste, fehler }
}

/** The panorama, turned like in Blender: a larger angle moves what lies further left into the
    middle (Blender's world mapping, positive turn = counter-clockwise from above). */
function Gedreht({ bild, drehung }: { bild: string; drehung: number }) {
  return (
    <div className="relative aspect-[2/1] w-full overflow-hidden rounded-md border border-white/10">
      <div
        className="flex h-full w-[200%]"
        style={{
          transform: `translateX(-${(((((360 - drehung) % 360) + 360) % 360) / 360) * 50}%)`,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- local preview through the route */}
        <img src={bild} alt="" className="h-full w-1/2 object-cover" />
        {/* eslint-disable-next-line @next/next/no-img-element -- the same, for the seam */}
        <img src={bild} alt="" className="h-full w-1/2 object-cover" />
      </div>
      <span
        className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-white/50"
        title="Die Mitte des Panoramas, wie es jetzt gedreht ist"
      />
    </div>
  )
}

function Zeile({
  titel,
  wert,
  min,
  max,
  schritt,
  anzeige,
  setze,
}: {
  titel: string
  wert: number
  min: number
  max: number
  schritt: number
  anzeige: string
  setze: (n: number) => void
}) {
  return (
    <label className="flex w-full flex-col gap-0.5 text-xs text-white/60">
      <span className="flex items-baseline justify-between">
        {titel}
        <span className="text-white/85 tabular-nums">{anzeige}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={schritt}
        value={wert}
        onChange={(e) => setze(Number(e.target.value))}
        className="h-1 w-full"
        style={{ accentColor: "#e87d0d" }}
      />
    </label>
  )
}

/** Choose an HDRI with its picture, then its strength and turn. */
export function HdriWahl({
  wert,
  setze,
  hinweis,
  spalten = 2,
  mitHintergrund = false,
  titel = true,
}: {
  wert: HdriWert
  setze: (neu: HdriWert) => void
  /** pictures side by side (the Tutorial Licht is wide) */
  spalten?: 2 | 4 | 6
  /** show the switch „HDRI als Hintergrund“ */
  mitHintergrund?: boolean
  /** its own title – off where a fold-out already says it */
  titel?: boolean
  /** a line under the title – where the HDRI shows */
  hinweis?: string
}) {
  const { liste, fehler } = useHdris()
  const gewaehlt = liste?.find((h) => h.datei === wert.hdri)
  const pakete = [...new Set((liste ?? []).map((h) => h.paket))]
  const ohneBild = (liste ?? []).some((h) => !h.bild)
  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        {titel ? (
          <span className="text-xs font-medium text-white/70">
            Umgebung (HDRI)
          </span>
        ) : null}
        {hinweis ? (
          <span className="text-[11px] leading-snug text-white/45">
            {hinweis}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => setze({ ...wert, hdri: null })}
        className={cn(
          "rounded-lg border px-2 py-1 text-left text-xs transition-colors",
          !wert.hdri
            ? "border-emerald-400/60 bg-emerald-400/15 text-emerald-200"
            : "border-white/10 bg-white/[0.02] text-white/55 hover:text-white/85"
        )}
      >
        Kein HDRI – nur Studio-Licht
      </button>
      {liste === null ? (
        <p className="text-[11px] text-white/45">HDRIs werden gesucht …</p>
      ) : fehler ? (
        <p className="text-[11px] text-red-300">{fehler}</p>
      ) : !liste.length ? (
        <p className="text-[11px] text-white/45">
          Keine HDRIs in der DAZ-Bibliothek gefunden (Runtime/Textures, .hdr
          oder .exr).
        </p>
      ) : (
        pakete.map((paket) => (
          <div key={paket} className="flex flex-col gap-1">
            <span className="text-[10px] tracking-wide text-white/40 uppercase">
              {paket}
            </span>
            <div
              className={cn(
                "grid gap-1",
                spalten === 6
                  ? "grid-cols-6"
                  : spalten === 4
                    ? "grid-cols-4"
                    : "grid-cols-2"
              )}
            >
              {liste
                .filter((h) => h.paket === paket)
                .map((h) => {
                  const an = h.datei === wert.hdri
                  return (
                    <button
                      key={h.datei}
                      type="button"
                      title={h.name}
                      onClick={() => setze({ ...wert, hdri: h.datei })}
                      className={cn(
                        "group relative aspect-[2/1] overflow-hidden rounded-md border bg-white/5 transition-colors",
                        an
                          ? "border-[#e87d0d] ring-1 ring-[#e87d0d]"
                          : "border-white/10 hover:border-white/40"
                      )}
                    >
                      {h.bild ? (
                        // eslint-disable-next-line @next/next/no-img-element -- local preview through the route
                        <img
                          src={h.bild}
                          alt=""
                          className="absolute inset-0 size-full object-cover"
                        />
                      ) : null}
                      <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1 text-[10px] text-white/90">
                        {h.name}
                      </span>
                    </button>
                  )
                })}
            </div>
          </div>
        ))
      )}
      {ohneBild ? (
        <p className="text-[10px] leading-snug text-white/40">
          Für fehlende Vorschaubilder einmal blender/daz/hdri_vorschau.py laufen
          lassen.
        </p>
      ) : null}
      {wert.hdri ? (
        <div
          className={cn(
            "flex gap-2 rounded-lg border border-white/10 bg-white/[0.02] p-2",
            spalten > 2 ? "flex-row items-center" : "flex-col"
          )}
        >
          {gewaehlt?.bild ? (
            <div className={spalten > 2 ? "w-48 shrink-0" : "w-full"}>
              <Gedreht bild={gewaehlt.bild} drehung={wert.drehung} />
            </div>
          ) : null}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Zeile
              titel="Stärke"
              wert={wert.staerke}
              min={0}
              max={4}
              schritt={0.05}
              anzeige={`${wert.staerke.toFixed(2)}×`}
              setze={(staerke) => setze({ ...wert, staerke })}
            />
            <Zeile
              titel="Drehung"
              wert={wert.drehung}
              min={0}
              max={355}
              schritt={5}
              anzeige={`${Math.round(wert.drehung)}°`}
              setze={(drehung) => setze({ ...wert, drehung })}
            />
            {mitHintergrund ? (
              <label className="flex items-center gap-2 text-xs text-white/70">
                <input
                  type="checkbox"
                  checked={!!wert.hintergrund}
                  onChange={(e) =>
                    setze({ ...wert, hintergrund: e.target.checked })
                  }
                  style={{ accentColor: "#e87d0d" }}
                />
                Als Hintergrund zeigen (statt der grauen Wand)
              </label>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
