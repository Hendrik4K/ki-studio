"use client"

import { useEffect, useState } from "react"
import { Eye, Footprints, Glasses, Shirt } from "lucide-react"

import type { ModelCheck } from "@/lib/studio/fashion-flow"
import { Kachel, KLAPP_MS, LADEN_MS, Leiste } from "./blender-modelle-daz"
import { teilBild } from "./blender-model-block"

type Stueck = ModelCheck["objekte"][number]

/** What a Vorlage of a Blender model wears: the pieces left out and the pieces' colours. */
export type TeileWert = {
  ausblenden: string[]
  farben?: Record<string, string>
}

/** The pieces of a model to choose from: clothes first (the always-worn ones after them), then
    accessories (glasses, jewellery – bigger tiles), each group in a fixed order. */
export function teileVon(check: ModelCheck): Stueck[] {
  const meshes = check.objekte.filter(
    (o) =>
      o.typ === "mesh" && (o.rolle === "kleidung" || o.rolle === "accessoire")
  )
  const titel = (o: Stueck) => o.titel ?? o.name.replace(/_Geo$/i, "")
  return [
    ...meshes.filter((o) => o.rolle === "kleidung" && !o.immer_an),
    ...meshes.filter((o) => o.rolle === "kleidung" && o.immer_an),
    ...meshes
      .filter((o) => o.rolle === "accessoire")
      .sort((a, b) => titel(a).localeCompare(titel(b), "de")),
  ]
}

/** a piece's picture in a colour (the check renders one per colour the piece offers) */
function farbBild(check: ModelCheck, name: string, farbe: string | undefined) {
  const datei = farbe ? check.teile_farben?.[name]?.[farbe] : undefined
  return datei
    ? check.vorschau.replace(/vorschau\.png(?=\?|$)/, datei)
    : (teilBild(check, name) ?? null)
}

/** pieces hidden from the list – per browser, per model file */
const VERSTECKT_KEY = "ki.blender-teile-ausgeblendet"

function versteckteLesen(): string[] {
  try {
    const roh = window.localStorage.getItem(VERSTECKT_KEY)
    const liste: unknown = roh ? JSON.parse(roh) : []
    return Array.isArray(liste)
      ? liste.filter((x): x is string => typeof x === "string")
      : []
  } catch {
    return []
  }
}

const titelKlasse =
  "flex h-8 items-center text-[22px] leading-none font-black tracking-wide text-[#e87d0d] uppercase"

/**
 * Dressing a Blender model for a Vorlage (Hendrik 19.11.2026) – the same handling as Eight's
 * clothes (DazAnziehen): one list of the pieces; clicking a piece shows its colours in the strip
 * above, the list never shifts. What he does not like he hides with the eye; „Alles aufdecken“
 * brings it all back. Glasses and jewellery are bigger tiles.
 *
 * The .blend says more about its pieces (ki_* properties, e.g. die Professorin from
 * blender/professorin_teilen.py): a German name, up to three colours, „immer an“ (the bikini under
 * her suit and her trousers – they can not be taken off, only coloured) and „nur mit“ (her blouse is an insert under
 * the jacket: without the jacket it is not worn). Blender keeps to the same rules when rendering.
 */
export function TeileAnziehen({
  check,
  wert,
  onChange,
}: {
  check: ModelCheck
  wert: TeileWert
  onChange: (wert: TeileWert) => void
}) {
  const stuecke = teileVon(check)
  const aus = new Set(wert.ausblenden)
  const datei = check.blend
  const titel = (o: Stueck) => o.titel ?? o.name.replace(/_Geo$/i, "")
  const partner = (o: Stueck) =>
    o.nur_mit ? stuecke.find((p) => p.name === o.nur_mit) : undefined
  /** can be worn now: its partner („nur mit“) is worn */
  const moeglich = (o: Stueck) => !o.nur_mit || !aus.has(o.nur_mit)
  const getragen = (o: Stueck) =>
    !!o.immer_an || (!aus.has(o.name) && moeglich(o))
  const farbeVon = (o: Stueck) =>
    o.farben?.some((f) => f.farbe === wert.farben?.[o.name])
      ? wert.farben?.[o.name]
      : undefined

  const [versteckt, setVersteckt] = useState<string[]>(() =>
    typeof window === "undefined" ? [] : versteckteLesen()
  )
  const verstecke = (liste: string[]) => {
    setVersteckt(liste)
    try {
      window.localStorage.setItem(VERSTECKT_KEY, JSON.stringify(liste))
    } catch {
      // private window: hidden only until the page closes
    }
  }
  const versteckId = (o: Stueck) => `${datei}:${o.name}`

  // the piece whose colours are in the strip, the one showing its bar, the picture it keeps
  const [offen, setOffen] = useState<string | null>(null)
  const [laedt, setLaedt] = useState<{
    id: string
    bild: string | null
    schritt: "balken" | "zu"
  } | null>(null)
  // bar runs → the strip empties → the new picture fades in
  useEffect(() => {
    if (!laedt) return
    const t = window.setTimeout(
      () => {
        if (laedt.schritt === "balken") {
          setOffen(null)
          setLaedt({ ...laedt, schritt: "zu" })
        } else setLaedt(null)
      },
      laedt.schritt === "balken" ? LADEN_MS : KLAPP_MS
    )
    return () => clearTimeout(t)
  }, [laedt])

  const setze = (patch: Partial<TeileWert>) => onChange({ ...wert, ...patch })
  const ohne = (liste: string[], ...namen: string[]) =>
    liste.filter((n) => !namen.includes(n))

  // on: worn, its colours in the strip – off: the tick goes. Always worn: only its colours.
  const umschalten = (o: Stueck) => {
    if (laedt) return
    if (offen === o.name) {
      setOffen(null)
      return
    }
    const hatFarben = !!o.farben?.length
    if (o.immer_an) {
      setOffen(hatFarben ? o.name : null)
      return
    }
    if (getragen(o)) {
      setze({ ausblenden: [...aus, o.name].sort() })
      setOffen(null)
      return
    }
    // worn again – a piece that only works with another brings that one along (blouse → jacket)
    const mit = partner(o)
    setze({
      ausblenden: ohne(wert.ausblenden, o.name, ...(mit ? [mit.name] : [])),
    })
    setOffen(hatFarben ? o.name : null)
  }

  const ausblenden = (o: Stueck) => {
    if (laedt) return
    if (!o.immer_an && !aus.has(o.name))
      setze({ ausblenden: [...aus, o.name].sort() })
    if (offen === o.name) setOffen(null)
    verstecke([...versteckt, versteckId(o)])
  }

  /** a colour picked: the same one only closes; another one – bar, strip empties, new picture */
  const farbeWaehlen = (o: Stueck, farbe: string | undefined) => {
    if (laedt) return
    if (farbe === farbeVon(o)) {
      setOffen(null)
      return
    }
    setLaedt({
      id: o.name,
      bild: farbBild(check, o.name, farbeVon(o)),
      schritt: "balken",
    })
    const farben = { ...wert.farben }
    if (farbe) farben[o.name] = farbe
    else delete farben[o.name]
    setze({ farben: Object.keys(farben).length ? farben : undefined })
  }

  const offenStueck = stuecke.find((o) => o.name === offen)
  const inLeiste = offenStueck?.farben?.length ? (
    <>
      <Kachel
        klein
        eintrag={{
          id: "",
          name: "wie geliefert",
          bild: farbBild(check, offenStueck.name, undefined),
        }}
        an={!farbeVon(offenStueck)}
        onClick={() => farbeWaehlen(offenStueck, undefined)}
      />
      {offenStueck.farben.map((f) => (
        <Kachel
          key={f.farbe}
          klein
          eintrag={{
            id: f.farbe,
            name: f.name,
            bild: farbBild(check, offenStueck.name, f.farbe),
          }}
          an={farbeVon(offenStueck) === f.farbe}
          onClick={() => farbeWaehlen(offenStueck, f.farbe)}
        />
      ))}
    </>
  ) : null

  const sichtbar = stuecke.filter((o) => !versteckt.includes(versteckId(o)))
  const zahlVersteckt = stuecke.length - sichtbar.length

  if (!stuecke.length)
    return (
      <span className="text-q-caption-sm-regular text-q-text-tertiary">
        In diesem Modell gibt es keine einzelnen Kleidungsstücke zum An- und
        Ausziehen.
      </span>
    )

  return (
    <div className="flex flex-col gap-2">
      {/* the open piece's name, big – otherwise the section's title */}
      {offenStueck ? (
        <span
          key={offenStueck.name}
          className="flex h-8 animate-in items-center truncate text-[22px] leading-none font-black text-[#f0a050] fade-in"
        >
          {titel(offenStueck)}
        </span>
      ) : (
        <span className={titelKlasse}>Kleidung und Schmuck</span>
      )}

      {/* the strip: colours of the piece just clicked */}
      <Leiste leer={!inLeiste}>
        {inLeiste ? (
          <div
            key={offen ?? ""}
            className="flex animate-in items-start gap-1.5 duration-300 fade-in slide-in-from-left-4"
          >
            {inLeiste}
          </div>
        ) : (
          <span
            title="Ein Teil anklicken – hier erscheinen seine Farben"
            className="flex min-h-[10.5rem] w-full items-center justify-center gap-6 text-white/20"
          >
            <Shirt className="size-10" strokeWidth={1.5} />
            <Footprints className="size-10" strokeWidth={1.5} />
            <Glasses className="size-10" strokeWidth={1.5} />
          </span>
        )}
      </Leiste>

      {/* one list of everything */}
      <div className="flex flex-wrap items-start gap-2">
        {sichtbar.map((o) => {
          const an = getragen(o)
          const halten = laedt?.id === o.name
          const mit = partner(o)
          return (
            <Kachel
              key={o.name}
              gross={o.rolle === "accessoire"}
              eintrag={{
                id: o.name,
                name: titel(o),
                bild: farbBild(check, o.name, an ? farbeVon(o) : undefined),
              }}
              an={an}
              offen={offen === o.name}
              gedimmt={!moeglich(o)}
              hinweis={
                o.immer_an
                  ? "bleibt immer an"
                  : mit && !moeglich(o)
                    ? `nur mit ${titel(mit)}`
                    : undefined
              }
              laedt={halten && laedt.schritt === "balken"}
              altBild={halten && laedt.schritt === "balken" ? laedt.bild : null}
              onClick={() => umschalten(o)}
              onAusblenden={o.immer_an ? undefined : () => ausblenden(o)}
            />
          )
        })}
        {zahlVersteckt ? (
          <button
            type="button"
            onClick={() =>
              verstecke(
                versteckt.filter(
                  (id) => !stuecke.some((o) => versteckId(o) === id)
                )
              )
            }
            title="Alle ausgeblendeten Teile wieder zeigen"
            className="flex aspect-[4/5] w-32 shrink-0 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#e87d0d]/50 bg-[#e87d0d]/[0.06] text-[12px] text-foreground transition-colors hover:border-[#e87d0d] hover:bg-[#e87d0d]/15"
          >
            <Eye className="size-6 text-[#f0a050]" />
            Alles aufdecken
            <span className="rounded-full bg-[#e87d0d] px-2 py-0.5 text-[11px] font-bold text-black">
              {zahlVersteckt}
            </span>
          </button>
        ) : null}
      </div>
      {stuecke.some((o) => o.nur_mit) ? (
        <p className="text-[10px] leading-snug text-q-text-tertiary">
          {stuecke
            .flatMap((o) => {
              const mit = partner(o)
              return mit ? [`${titel(o)} gibt es nur mit ${titel(mit)}`] : []
            })
            .join(", ")}{" "}
          – das Modell hat dafür nur einen Einsatz unter dem Teil.
        </p>
      ) : null}
    </div>
  )
}
