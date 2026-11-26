"use client"

import { useEffect, useState } from "react"
import { Footprints, Glasses, Shirt } from "lucide-react"

import type { ModelCheck } from "@/lib/studio/fashion-flow"
import {
  istProfessorinDatei,
  mitPaaren,
  profAusblenden,
  PROF_HOSE,
  PROF_JACKE,
} from "@/lib/studio/professorin-kleidung"
import {
  ArchivZeile,
  Genesis9Marke,
  Kachel,
  KLAPP_MS,
  LADEN_MS,
  Leiste,
  TeileKasten,
  useRutschen,
} from "./blender-modelle-daz"
import { teilBild } from "./blender-model-block"
import { useFsk18Fest } from "./fsk18"

/** a piece as Blender read it – pflicht_ohne (modell_aufnahmen.py): it may only come off while these
    pieces are worn (the Professorin, 21.11.2026: the bikini top only under the jacket, the jacket only
    over the bikini top – one of them always stays on) */
type Stueck = ModelCheck["objekte"][number] & { pflicht_ohne?: string[] }

/** What a Vorlage of a Blender model wears: the pieces left out and the pieces' colours. */
export type TeileWert = {
  ausblenden: string[]
  farben?: Record<string, string>
}

/** The pieces of a model to choose from: clothes first (the always-worn ones after them), then
    accessories (glasses, jewellery), each group in a fixed order. */
export function teileVon(check: ModelCheck): Stueck[] {
  // die Professorin's pairs (Hendrik 26.11.2026): jacket ↔ bikini top, trousers ↔ bikini bottom
  const meshes: Stueck[] = mitPaaren(
    (check.objekte as Stueck[]).filter(
      (o) =>
        o.typ === "mesh" &&
        (o.rolle === "kleidung" || o.rolle === "accessoire")
    ),
    check.blend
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
 * Dressing a Blender model for a Vorlage – the same handling as Eight's clothes (DazAnziehen, Hendrik
 * 21.11.2026): one list of the pieces; a click on a piece not worn puts it on (its colours open in the
 * strip above), a click on a worn piece opens its colours, „Ausziehen“ (the shirt in the bar under the
 * picture) takes it off – a piece taken off stays in the list and can be chosen again. The eye hides a
 * tile; „Alles aufdecken“ brings it all back.
 *
 * The .blend says more about its pieces (ki_* properties, e.g. die Professorin from
 * blender/professorin_teilen.py): a German name, up to three colours, „immer an“ (no „Ausziehen“, no eye,
 * no note), „pflicht ohne“ – a pair (Hendrik 26.11.2026: jacket ↔ bikini top, trousers ↔ bikini bottom):
 * taking off the last of a pair puts the other one on, so one of them is always worn) and „nur mit“ (her blouse is an insert under the jacket: without the jacket it is not
 * worn). With the FSK-18-Schutz fixed her jacket and trousers stay on too (as strict as Eight). Blender
 * keeps to the same rules when rendering (modell_aufnahmen.py), the server when saving.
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
  /** a piece by its name is worn (a missing one is not) */
  const traegt = (name: string, ausblenden: Set<string>): boolean => {
    const p = stuecke.find((x) => x.name === name)
    return (
      !!p &&
      (!!p.immer_an ||
        (!ausblenden.has(p.name) && (!p.nur_mit || !ausblenden.has(p.nur_mit))))
    )
  }
  /** must stay on now: its partner (pflicht_ohne) is not all worn – the bikini top without jacket
      (Hausregel „geschmackvoll“) */
  const pflicht = (o: Stueck, ausblenden: Set<string> = aus) =>
    !!o.pflicht_ohne?.length &&
    o.pflicht_ohne.some((n) => !traegt(n, ausblenden))
  const getragen = (o: Stueck) =>
    !!o.immer_an || pflicht(o) || (!aus.has(o.name) && moeglich(o))
  // die Professorin: with the protection fixed jacket and trousers stay on (lib/studio/professorin-kleidung.ts)
  const fest = useFsk18Fest()
  const prof = istProfessorinDatei(datei)
  const festAn = (o: Stueck) =>
    prof && fest && (o.name === PROF_JACKE || o.name === PROF_HOSE)
  /** can be taken off now – never what is always on or fixed; the last of a pair can: its partner is
      put on instead (Hendrik 26.11.2026) */
  const ablegbar = (o: Stueck) => getragen(o) && !o.immer_an && !festAn(o)
  /** the list without o – and with its partner(s) put on, so of a pair one is always worn */
  const ohneStueck = (o: Stueck) =>
    [
      ...[...aus].filter((n) => !o.pflicht_ohne?.includes(n)),
      o.name,
    ].sort()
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

  // a piece that must stay on (pflicht) is never in the list of pieces left out; die Professorin's
  // rules once more (the same the server and Blender keep to)
  const setze = (patch: Partial<TeileWert>) => {
    const neu = { ...wert, ...patch }
    const liste = new Set(neu.ausblenden)
    const erlaubt = neu.ausblenden.filter((n) => {
      const o = stuecke.find((x) => x.name === n)
      return !o || !pflicht(o, liste)
    })
    onChange({
      ...neu,
      ausblenden: prof ? profAusblenden(erlaubt, fest) : erlaubt,
    })
  }
  const ohne = (liste: string[], ...namen: string[]) =>
    liste.filter((n) => !namen.includes(n))

  // as with Eight: a worn piece opens its colours (without colours a click takes it off, where it
  // may come off) – „Ausziehen“ takes it off; a piece not worn is put on
  const umschalten = (o: Stueck) => {
    if (laedt) return
    if (offen === o.name) {
      setOffen(null)
      return
    }
    const hatFarben = !!o.farben?.length
    if (getragen(o)) {
      if (hatFarben) setOffen(o.name)
      else if (ablegbar(o)) {
        setze({ ausblenden: ohneStueck(o) })
        setOffen(null)
      }
      return
    }
    // worn again – a piece that only works with another brings that one along (blouse → jacket)
    const mit = partner(o)
    setze({
      ausblenden: ohne(wert.ausblenden, o.name, ...(mit ? [mit.name] : [])),
    })
    setOffen(hatFarben ? o.name : null)
  }

  /** „Ausziehen“: the piece taken off – it stays in the list, a click puts it on again */
  const ausziehen = (o: Stueck) => {
    if (laedt || !ablegbar(o)) return
    setze({ ausblenden: ohneStueck(o) })
    if (offen === o.name) setOffen(null)
  }

  const ausblenden = (o: Stueck) => {
    if (laedt) return
    if (ablegbar(o)) setze({ ausblenden: ohneStueck(o) })
    if (offen === o.name) setOffen(null)
    verstecke([...versteckt, versteckId(o)])
  }

  // „Alles aufdecken“: the pieces that come back fade in
  const [neuDa, setNeuDa] = useState<string[]>([])
  useEffect(() => {
    if (!neuDa.length) return
    const t = window.setTimeout(() => setNeuDa([]), 600)
    return () => clearTimeout(t)
  }, [neuDa])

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

  // Punkt 6 (Hendrik 22.11.2026, Runde 2): the pieces worn first – top left – the rest behind them, each in its
  // order; a piece put on or taken off glides to its new place
  const sichtbar = stuecke
    .filter((o) => !versteckt.includes(versteckId(o)))
    .map((o, i) => ({ o, i, an: getragen(o) }))
    .sort((a, b) => Number(b.an) - Number(a.an) || a.i - b.i)
    .map(({ o }) => o)
  const rutschBox = useRutschen(sichtbar.map((o) => o.name).join("|"))
  // the archive: this model's pieces hidden with the eye
  const archiv = stuecke
    .filter((o) => versteckt.includes(versteckId(o)))
    .map((o) => ({
      id: versteckId(o),
      name: titel(o),
      bild: farbBild(check, o.name, undefined),
    }))

  if (!stuecke.length)
    return (
      <span className="text-q-caption-sm-regular text-q-text-tertiary">
        In diesem Modell gibt es keine einzelnen Kleidungsstücke zum An- und
        Ausziehen.
      </span>
    )

  return (
    <div data-kleidung-anker className="flex flex-col gap-2">
      {/* the open piece's name, big – otherwise the section's title */}
      {offenStueck ? (
        <span
          key={offenStueck.name}
          className="flex h-8 animate-in items-center truncate text-[22px] leading-none font-black text-[#f0a050] fade-in"
        >
          {titel(offenStueck)}
        </span>
      ) : (
        <span className="flex h-8 items-center gap-2.5">
          <span className={titelKlasse}>Kleidung und Schmuck</span>
          {/* Runde 5c W6: a model Blender recognised as Genesis 9 (an exported DAZ figure) */}
          {check.daz === "Genesis 9" ? <Genesis9Marke /> : null}
        </span>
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

      {/* Hendrik 26.11.2026: no FSK-18 note here any more – the cover itself stays (Fsk18, settings) */}

      {/* one list of everything – it scrolls on its own under the strip */}
      <TeileKasten>
        <div ref={rutschBox} className="relative flex flex-wrap items-start gap-2">
          {sichtbar.map((o) => {
            const an = getragen(o)
            const halten = laedt?.id === o.name
            const mit = partner(o)
            // Hendrik 21.11.2026: like Eight – „Ausziehen“ only where the piece may come off; the bikini
            // bottom has no bar at all (no „Ausziehen“, no eye) and no note
            return (
              <Kachel
                key={o.name}
                rutschId={o.name}
                eintrag={{
                  id: o.name,
                  name: titel(o),
                  bild: farbBild(check, o.name, an ? farbeVon(o) : undefined),
                }}
                an={an}
                offen={offen === o.name}
                gedimmt={!moeglich(o)}
                hinweis={
                  mit && !moeglich(o) ? `nur mit ${titel(mit)}` : undefined
                }
                laedt={halten && laedt.schritt === "balken"}
                altBild={
                  halten && laedt.schritt === "balken" ? laedt.bild : null
                }
                neu={neuDa.includes(versteckId(o))}
                onClick={() => umschalten(o)}
                onAusziehen={ablegbar(o) ? () => ausziehen(o) : undefined}
                onAusblenden={o.immer_an ? undefined : () => ausblenden(o)}
              />
            )
          })}
        </div>
      </TeileKasten>
      {/* under the list, never scrolling with it: the archive (as with Eight) */}
      <ArchivZeile
        eintraege={archiv}
        onZurueck={(id) => {
          setNeuDa([id])
          verstecke(versteckt.filter((x) => x !== id))
        }}
        onAlle={() => {
          const zurueck = archiv.map((e) => e.id)
          setNeuDa(zurueck)
          verstecke(versteckt.filter((id) => !zurueck.includes(id)))
        }}
      />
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
