"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import {
  Check,
  ExternalLink,
  FileCode2,
  FileDiff,
  FolderOpen,
  FolderSearch,
  History,
  LayoutTemplate,
  Loader2,
  Monitor,
  RefreshCw,
  ScanSearch,
  ShieldCheck,
  Smartphone,
  Square,
  Tablet,
  TriangleAlert,
  Undo2,
  Redo2,
  Wand2,
  X,
} from "lucide-react"

import { cn } from "@/lib/utils"

import { ToolPills } from "./tool-bar"

/**
 * Code-Werkstatt – the area "Code" on this PC: open a folder with an existing website, let a small local code
 * model review it or change it on request, see every change as a comparison (diff) and in the preview first,
 * then apply or discard it. The bridge (~/ki-studio/code-werkstatt.py) does all reading and writing, only inside
 * the chosen folder, and saves the old files before every change; the browser only shows.
 */

// --- what the bridge answers ------------------------------------------------------------------------------------

type Datei = { pfad: string; groesse: number; text: boolean; zeit: number }
type Eintrag = {
  id: string
  zeit: number
  auftrag: string
  modell: string
  status: "aktiv" | "zurueckgenommen"
  dateien: { pfad: string; neu: boolean }[]
}
type Ordner = {
  pfad: string
  name: string
  dateien: Datei[]
  stand: string
  seiten: string[]
  vorschau: string
  sicherungen: string
  neu_gesichert: boolean
  verlauf: Eintrag[]
  hinweis: string | null
}
type Zeile = { a: " " | "-" | "+"; t: string; l?: number; r?: number }
type DateiVergleich = {
  pfad: string
  neu: boolean
  abschnitte: Zeile[][]
  plus: number
  minus: number
}
type Fehlschlag = { datei: string; grund: string; suchen: string }
type Vorschlag = {
  id: string
  erklaerung: string
  fehler: Fehlschlag[]
  vorschau: string
  dateien: DateiVergleich[]
}
type Punkt = {
  datei: string
  schwere: "hoch" | "mittel" | "niedrig"
  bereich: string
  titel: string
  erklaerung: string
  vorschlag: string
  quelle: string
}
type Pruefung = { zusammenfassung: string; punkte: Punkt[] }
type Ergebnis =
  | ({ art: "pruefen" } & Pruefung)
  | {
      art: "aendern"
      vorschlag: Vorschlag | null
      erklaerung?: string
      fehler?: Fehlschlag[]
    }
  | { art: "geruest"; vorschlag: Vorschlag }
type AuftragStand = {
  id: string
  art: "pruefen" | "aendern" | "geruest"
  status: "wartet" | "laeuft" | "fertig" | "fehler" | "abgebrochen"
  schritt: string
  zeichen: number
  denk_zeichen: number
  modell: string
  sekunden: number
  ergebnis?: Ergebnis
  fehler?: string
  /** e.g. the graphics card was busy, so the model runs partly in RAM */
  hinweis?: string | null
}
type Modell = {
  name: string
  titel: string
  gb: number
  info: string
  installiert: boolean
}

async function werkstatt<T>(
  aktion: string,
  daten: Record<string, unknown> = {}
): Promise<T> {
  const response = await fetch("/api/code-werkstatt", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ aktion, ...daten }),
  })
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const error =
      payload && typeof payload === "object" && "error" in payload
        ? String((payload as { error: unknown }).error)
        : `Die Code-Werkstatt antwortet nicht (${response.status}).`
    throw new Error(error)
  }
  return payload as T
}

const fehlerText = (caught: unknown) =>
  caught instanceof Error ? caught.message : String(caught)

// what this browser remembers: the open folder, the job that belongs to it, model and view
const MERKEN = "code-werkstatt"
type Gemerkt = {
  pfad?: string
  auftrag?: string
  modell?: string
  denken?: boolean
  geraet?: Geraet
}
function gemerkt(): Gemerkt {
  try {
    const wert: unknown = JSON.parse(
      window.localStorage.getItem(MERKEN) ?? "{}"
    )
    return wert && typeof wert === "object" ? (wert as Gemerkt) : {}
  } catch {
    return {}
  }
}
function merken(aenderung: Gemerkt) {
  try {
    window.localStorage.setItem(
      MERKEN,
      JSON.stringify({ ...gemerkt(), ...aenderung })
    )
  } catch {
    // storage blocked: only for now
  }
}

type Geraet = "handy" | "tablet" | "desktop"
const GERAETE: {
  id: Geraet
  titel: string
  breite: string
  icon: typeof Monitor
}[] = [
  { id: "desktop", titel: "Desktop", breite: "100%", icon: Monitor },
  { id: "tablet", titel: "Tablet (820 px)", breite: "820px", icon: Tablet },
  { id: "handy", titel: "Handy (390 px)", breite: "390px", icon: Smartphone },
]

const BEISPIELE = [
  "Mach die Navigation auf dem Handy zu einem Menü-Knopf",
  "Ändere die Hauptfarbe in ein dunkles Blau",
  "Füge unten einen Abschnitt mit Kontaktformular hinzu",
]

// --- the page ----------------------------------------------------------------------------------------------------

export function CodeWerkstatt() {
  const [ordner, setOrdner] = useState<Ordner | null>(null)
  const [oeffnet, setOeffnet] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const [reiter, setReiter] = useState<"bearbeiten" | "geruest">("bearbeiten")
  const [modelle, setModelle] = useState<Modell[]>([])
  const [modell, setModell] = useState<string | null>(null)
  const [denken, setDenken] = useState(true)
  const [geraet, setGeraet] = useState<Geraet>("desktop")
  const [ansicht, setAnsicht] = useState<"vorschau" | "vergleich" | "code">(
    "vorschau"
  )
  // the page the preview loads, and the one it reports while someone clicks around in it
  const [seite, setSeite] = useState("index.html")
  const [aktuelleSeite, setAktuelleSeite] = useState("index.html")
  const [neuLaden, setNeuLaden] = useState(0)
  const [mitAenderung, setMitAenderung] = useState(true)
  const [codeDatei, setCodeDatei] = useState<string | null>(null)
  const [codeInhalt, setCodeInhalt] = useState<string | null>(null)
  const [anweisung, setAnweisung] = useState("")
  const [auftrag, setAuftrag] = useState<AuftragStand | null>(null)
  const [pruefung, setPruefung] = useState<Pruefung | null>(null)
  const [vorschlag, setVorschlag] = useState<Vorschlag | null>(null)
  const [ohneVorschlag, setOhneVorschlag] = useState<{
    erklaerung: string
    fehler: Fehlschlag[]
  } | null>(null)
  const [verlauf, setVerlauf] = useState<Eintrag[]>([])
  const [beschaeftigt, setBeschaeftigt] = useState<string | null>(null)
  const [konflikt, setKonflikt] = useState<{
    eintrag: string
    dateien: string[]
    wiederherstellen: boolean
  } | null>(null)
  const standRef = useRef<string | null>(null)
  const frameRef = useRef<HTMLIFrameElement | null>(null)
  const eingabeRef = useRef<HTMLTextAreaElement | null>(null)

  const ergebnisZeigen = useCallback((stand: AuftragStand) => {
    const ergebnis = stand.ergebnis
    if (stand.status === "fehler") setFehler(stand.fehler ?? "Fehler")
    if (stand.status !== "fertig" || !ergebnis) return
    if (ergebnis.art === "pruefen") {
      setPruefung({
        zusammenfassung: ergebnis.zusammenfassung,
        punkte: ergebnis.punkte,
      })
      return
    }
    if (ergebnis.art === "geruest") return // belongs to the tab "Neues Grundgerüst"
    if (ergebnis.vorschlag) {
      setVorschlag(ergebnis.vorschlag)
      setOhneVorschlag(null)
      setMitAenderung(true)
      setAnsicht("vergleich")
    } else {
      setOhneVorschlag({
        erklaerung: ergebnis.erklaerung ?? "",
        fehler: ergebnis.fehler ?? [],
      })
    }
  }, [])

  const oeffnen = useCallback(
    async (pfad: string, auftragId?: string) => {
      setOeffnet(true)
      setFehler(null)
      try {
        const offen = await werkstatt<Ordner>("oeffnen", { pfad })
        setOrdner(offen)
        setVerlauf(offen.verlauf)
        standRef.current = offen.stand
        const start = offen.seiten.includes("index.html")
          ? "index.html"
          : (offen.seiten[0] ?? "index.html")
        setSeite(start)
        setAktuelleSeite(start)
        setAnsicht("vorschau")
        setCodeDatei(null)
        setCodeInhalt(null)
        setVorschlag(null)
        setPruefung(null)
        setOhneVorschlag(null)
        setAuftrag(null)
        merken({ pfad: offen.pfad, auftrag: auftragId })
        // a job from before (page reloaded, or Code opened again): its state, its result
        if (auftragId) {
          const stand = await werkstatt<AuftragStand>("auftrag", {
            auftrag: auftragId,
          }).catch(() => null)
          if (stand) {
            setAuftrag(stand)
            ergebnisZeigen(stand)
          }
        }
      } catch (caught) {
        setFehler(fehlerText(caught))
      } finally {
        setOeffnet(false)
      }
    },
    [ergebnisZeigen]
  )

  // start: the models, and the folder (and job) of last time
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const alt = gemerkt()
      if (alt.denken === false) setDenken(false)
      if (alt.geraet) setGeraet(alt.geraet)
      void werkstatt<{ modelle: Modell[]; standard: string | null }>("modelle")
        .then((antwort) => {
          setModelle(antwort.modelle)
          const wahl = antwort.modelle.find(
            (m) => m.name === alt.modell && m.installiert
          )
          setModell(wahl?.name ?? antwort.standard)
        })
        .catch((caught) => setFehler(fehlerText(caught)))
      if (alt.pfad) void oeffnen(alt.pfad, alt.auftrag)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [oeffnen])

  // the running job: its state every second until it is done
  useEffect(() => {
    if (
      !auftrag ||
      (auftrag.status !== "wartet" && auftrag.status !== "laeuft")
    )
      return
    const timer = window.setTimeout(() => {
      void werkstatt<AuftragStand>("auftrag", { auftrag: auftrag.id })
        .then((stand) => {
          setAuftrag(stand)
          if (stand.status !== "wartet" && stand.status !== "laeuft")
            ergebnisZeigen(stand)
        })
        .catch((caught) => {
          setAuftrag({ ...auftrag, status: "fehler" })
          setFehler(fehlerText(caught))
        })
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [auftrag, ergebnisZeigen])

  // live preview: when a file in the folder changes (here or in another editor), reload
  const ordnerPfad = ordner?.pfad
  useEffect(() => {
    if (!ordnerPfad) return
    const timer = window.setInterval(() => {
      if (document.hidden) return
      void werkstatt<{ stand: string; dateien: Datei[]; seiten: string[] }>(
        "stand",
        { pfad: ordnerPfad }
      )
        .then((antwort) => {
          if (antwort.stand === standRef.current) return
          standRef.current = antwort.stand
          setOrdner((alt) =>
            alt && alt.pfad === ordnerPfad
              ? { ...alt, dateien: antwort.dateien, seiten: antwort.seiten }
              : alt
          )
          setNeuLaden((n) => n + 1)
        })
        .catch(() => undefined)
    }, 3000)
    return () => window.clearInterval(timer)
  }, [ordnerPfad])

  // the preview tells which of its pages is open (only from our own frame)
  useEffect(() => {
    const melden = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return
      const daten: unknown = event.data
      if (
        daten &&
        typeof daten === "object" &&
        "codeWerkstattSeite" in daten &&
        typeof daten.codeWerkstattSeite === "string"
      )
        setAktuelleSeite(
          decodeURIComponent(daten.codeWerkstattSeite).replace(/^\/+/, "") ||
            "index.html"
        )
    }
    window.addEventListener("message", melden)
    return () => window.removeEventListener("message", melden)
  }, [])

  // the code of a file
  useEffect(() => {
    if (!ordnerPfad || !codeDatei) return
    let aktuell = true
    void werkstatt<{ inhalt: string }>("datei", {
      pfad: ordnerPfad,
      datei: codeDatei,
    })
      .then((antwort) => {
        if (aktuell) setCodeInhalt(antwort.inhalt)
      })
      .catch((caught) => {
        if (aktuell)
          setCodeInhalt(`Kann die Datei nicht zeigen: ${fehlerText(caught)}`)
      })
    return () => {
      aktuell = false
    }
  }, [ordnerPfad, codeDatei, neuLaden])

  const laeuft =
    !!auftrag && (auftrag.status === "wartet" || auftrag.status === "laeuft")

  const starten = async (art: "pruefen" | "aendern", text?: string) => {
    if (!ordner || laeuft) return
    setFehler(null)
    setOhneVorschlag(null)
    if (art === "pruefen") setPruefung(null)
    // a waiting proposal goes when a new change is asked for
    if (art === "aendern" && vorschlag) {
      void werkstatt("verwerfen", { vorschlag: vorschlag.id }).catch(
        () => undefined
      )
      setVorschlag(null)
      setAnsicht("vorschau")
    }
    try {
      const antwort = await werkstatt<{ auftrag: string }>(art, {
        pfad: ordner.pfad,
        text: text ?? anweisung,
        modell,
        denken,
        // what is open right now is likely what it is about
        fokus: [aktuelleSeite, ...(codeDatei ? [codeDatei] : [])],
      })
      merken({ auftrag: antwort.auftrag })
      setAuftrag({
        id: antwort.auftrag,
        art,
        status: "wartet",
        schritt: "wartet auf die Grafikkarte …",
        zeichen: 0,
        denk_zeichen: 0,
        modell: modelle.find((m) => m.name === modell)?.titel ?? "",
        sekunden: 0,
      })
    } catch (caught) {
      setFehler(fehlerText(caught))
    }
  }

  const abbrechen = () => {
    if (!auftrag) return
    void werkstatt("abbrechen", { auftrag: auftrag.id }).catch(() => undefined)
    setAuftrag({ ...auftrag, status: "abgebrochen" })
  }

  const uebernehmen = async () => {
    if (!vorschlag || !ordner) return
    setBeschaeftigt("uebernehmen")
    setFehler(null)
    try {
      const antwort = await werkstatt<{ verlauf: Eintrag[] }>("uebernehmen", {
        vorschlag: vorschlag.id,
      })
      setVerlauf(antwort.verlauf)
      setVorschlag(null)
      setAnweisung("")
      setAnsicht("vorschau")
      setNeuLaden((n) => n + 1)
      merken({ auftrag: undefined })
    } catch (caught) {
      setFehler(fehlerText(caught))
    } finally {
      setBeschaeftigt(null)
    }
  }

  const verwerfen = () => {
    if (!vorschlag) return
    void werkstatt("verwerfen", { vorschlag: vorschlag.id }).catch(
      () => undefined
    )
    setVorschlag(null)
    setAnsicht("vorschau")
    merken({ auftrag: undefined })
  }

  const zuruecknehmen = async (
    eintrag: string,
    wiederherstellen: boolean,
    trotzdem = false
  ) => {
    if (!ordner) return
    setBeschaeftigt(eintrag)
    setFehler(null)
    try {
      const antwort = await werkstatt<{
        verlauf?: Eintrag[]
        konflikt?: string[]
      }>(wiederherstellen ? "wiederherstellen" : "rueckgaengig", {
        pfad: ordner.pfad,
        eintrag,
        trotzdem,
      })
      if (antwort.konflikt) {
        setKonflikt({ eintrag, dateien: antwort.konflikt, wiederherstellen })
        return
      }
      setKonflikt(null)
      if (antwort.verlauf) setVerlauf(antwort.verlauf)
      setNeuLaden((n) => n + 1)
    } catch (caught) {
      setFehler(fehlerText(caught))
    } finally {
      setBeschaeftigt(null)
    }
  }

  const ordnerWaehlen = async () => {
    setFehler(null)
    try {
      const antwort = await werkstatt<{ pfad?: string }>("ordner-waehlen", {
        start: ordner?.pfad,
      })
      if (antwort.pfad) await oeffnen(antwort.pfad)
    } catch (caught) {
      setFehler(fehlerText(caught))
    }
  }

  const zeigen = (was: "website" | "sicherungen") => {
    if (!ordner) return
    void werkstatt("zeigen", { pfad: ordner.pfad, was }).catch((caught) =>
      setFehler(fehlerText(caught))
    )
  }

  const schliessen = () => {
    if (vorschlag)
      void werkstatt("verwerfen", { vorschlag: vorschlag.id }).catch(
        () => undefined
      )
    setOrdner(null)
    setVorschlag(null)
    setPruefung(null)
    setAuftrag(null)
    setFehler(null)
    merken({ pfad: undefined, auftrag: undefined })
  }

  const vorschauBasis =
    vorschlag && mitAenderung ? vorschlag.vorschau : ordner?.vorschau
  const vorschauAdresse = vorschauBasis
    ? vorschauBasis + seite.split("/").map(encodeURIComponent).join("/")
    : null

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-6 pt-4 pb-4">
      <ToolPills
        entries={[
          {
            key: "bearbeiten",
            active: reiter === "bearbeiten",
            icon: Wand2,
            label: "Website bearbeiten",
            onClick: () => setReiter("bearbeiten"),
          },
          {
            key: "geruest",
            active: reiter === "geruest",
            icon: LayoutTemplate,
            label: "Neues Grundgerüst",
            onClick: () => setReiter("geruest"),
          },
        ]}
      />
      <div className="flex min-w-0 items-center gap-4">
        <h1 className="flex min-w-0 flex-1 items-baseline gap-3 text-2xl font-bold tracking-tight text-foreground">
          Code
          <span className="truncate text-q-body-sm-regular font-normal tracking-normal text-q-text-secondary">
            {reiter === "geruest"
              ? "Neue Website von Grund auf – beschreiben, in der Vorschau ansehen, anlegen."
              : "Website bearbeiten – Änderung beschreiben, im Vergleich prüfen, übernehmen. Vor jeder Änderung wird gesichert."}
          </span>
        </h1>
      </div>

      {reiter === "geruest" ? (
        <GeruestReiter
          modelle={modelle}
          modell={modell}
          onFertig={(pfad) => {
            setReiter("bearbeiten")
            void oeffnen(pfad)
          }}
        />
      ) : !ordner ? (
        <OrdnerWahl
          oeffnet={oeffnet}
          fehler={fehler}
          onOeffnen={(pfad) => void oeffnen(pfad)}
          onWaehlen={() => void ordnerWaehlen()}
        />
      ) : (
        <>
          <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2">
            <FolderOpen className="size-4 shrink-0 text-primary" />
            <span className="font-semibold text-foreground">{ordner.name}</span>
            <span
              className="min-w-0 flex-1 truncate text-xs text-q-text-tertiary"
              title={ordner.pfad}
            >
              {ordner.pfad}
            </span>
            <LeisteKnopf
              data-nur-vor-ort
              onClick={() => zeigen("website")}
              title="Den Website-Ordner im Dateimanager öffnen"
            >
              Im Dateimanager
            </LeisteKnopf>
            <LeisteKnopf
              data-nur-vor-ort
              onClick={() => zeigen("sicherungen")}
              title={`Sicherungen dieser Website: ${ordner.sicherungen}`}
            >
              <ShieldCheck className="size-3.5" />
              Sicherungen
            </LeisteKnopf>
            <LeisteKnopf
              onClick={schliessen}
              title="Einen anderen Website-Ordner öffnen"
            >
              Anderer Ordner
            </LeisteKnopf>
          </div>
          {ordner.hinweis ? (
            <p className="-mt-2 text-xs text-amber-300">{ordner.hinweis}</p>
          ) : null}

          <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_380px] lg:overflow-hidden">
            <Mitte
              ordner={ordner}
              ansicht={ansicht}
              onAnsicht={setAnsicht}
              vorschlag={vorschlag}
              mitAenderung={mitAenderung}
              onMitAenderung={setMitAenderung}
              adresse={vorschauAdresse}
              neuLaden={neuLaden}
              onNeuLaden={() => {
                setSeite(aktuelleSeite)
                setNeuLaden((n) => n + 1)
              }}
              aktuelleSeite={aktuelleSeite}
              onSeite={(neu) => {
                setSeite(neu)
                setAktuelleSeite(neu)
                setNeuLaden((n) => n + 1)
              }}
              geraet={geraet}
              onGeraet={(neu) => {
                setGeraet(neu)
                merken({ geraet: neu })
              }}
              frameRef={frameRef}
              codeDatei={codeDatei}
              codeInhalt={codeInhalt}
              onCodeDatei={(datei) => {
                setCodeInhalt(null)
                setCodeDatei(datei)
                setAnsicht("code")
              }}
            />

            <aside className="flex min-h-0 flex-col gap-3 lg:overflow-y-auto lg:pr-1">
              <AuftragFeld
                anweisung={anweisung}
                onAnweisung={setAnweisung}
                eingabeRef={eingabeRef}
                laeuft={laeuft}
                modelle={modelle}
                modell={modell}
                onModell={(name) => {
                  setModell(name)
                  merken({ modell: name })
                }}
                denken={denken}
                onDenken={(an) => {
                  setDenken(an)
                  merken({ denken: an })
                }}
                onAendern={() => void starten("aendern")}
                onPruefen={() => void starten("pruefen")}
              />

              {auftrag && auftrag.status !== "fertig" ? (
                <AuftragKarte auftrag={auftrag} onAbbrechen={abbrechen} />
              ) : null}

              {fehler ? (
                <p
                  role="alert"
                  className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200"
                >
                  {fehler}
                </p>
              ) : null}

              {vorschlag ? (
                <VorschlagKarte
                  vorschlag={vorschlag}
                  beschaeftigt={beschaeftigt === "uebernehmen"}
                  onUebernehmen={() => void uebernehmen()}
                  onVerwerfen={verwerfen}
                  onVergleich={() => setAnsicht("vergleich")}
                  onVorschau={() => {
                    setMitAenderung(true)
                    setAnsicht("vorschau")
                  }}
                />
              ) : null}

              {ohneVorschlag ? (
                <Karte titel="Keine Änderung vorgeschlagen">
                  <p className="text-sm whitespace-pre-line text-q-text-secondary">
                    {ohneVorschlag.erklaerung ||
                      "Das Modell hat keine passende Stelle gefunden. Beschreibe die Änderung bitte genauer."}
                  </p>
                  <Fehlschlaege fehler={ohneVorschlag.fehler} />
                </Karte>
              ) : null}

              {pruefung ? (
                <PruefungKarte
                  pruefung={pruefung}
                  onBeheben={(punkt) => {
                    setAnweisung(
                      `${punkt.vorschlag || punkt.titel}${punkt.datei ? ` (Datei: ${punkt.datei})` : ""}`
                    )
                    eingabeRef.current?.focus()
                  }}
                  onSchliessen={() => setPruefung(null)}
                />
              ) : null}

              <VerlaufKarte
                verlauf={verlauf}
                beschaeftigt={beschaeftigt}
                konflikt={konflikt}
                onZurueck={(eintrag, wieder, trotzdem) =>
                  void zuruecknehmen(eintrag, wieder, trotzdem)
                }
                onKonfliktWeg={() => setKonflikt(null)}
              />
            </aside>
          </div>
        </>
      )}
    </div>
  )
}

// --- a new website from scratch -------------------------------------------------------------------------------------

const WEITERE_SEITEN = ["Über uns", "Leistungen", "Galerie", "Kontakt"]
const STILE = [
  "Hell und freundlich",
  "Dunkel und edel",
  "Bunt und verspielt",
  "Schlicht und sachlich",
]
const GERUEST_MERKEN = "code-werkstatt-geruest"

function GeruestReiter({
  modelle,
  modell,
  onFertig,
}: {
  modelle: Modell[]
  modell: string | null
  onFertig: (pfad: string) => void
}) {
  const [name, setName] = useState("")
  const [beschreibung, setBeschreibung] = useState("")
  const [seiten, setSeiten] = useState<string[]>([])
  const [stil, setStil] = useState(STILE[0]!)
  const [farbe, setFarbe] = useState("#2f6fed")
  // the folder the new website goes into; empty: Ergebnisse/KI-Websites
  const [ort, setOrt] = useState("")
  const [websites, setWebsites] = useState("")
  const [auftrag, setAuftrag] = useState<AuftragStand | null>(null)
  const [vorschlag, setVorschlag] = useState<Vorschlag | null>(null)
  const [fehler, setFehler] = useState<string | null>(null)
  const [legtAn, setLegtAn] = useState(false)

  const zeigen = useCallback((stand: AuftragStand) => {
    if (stand.status === "fehler") setFehler(stand.fehler ?? "Fehler")
    if (stand.status === "fertig" && stand.ergebnis?.art === "geruest")
      setVorschlag(stand.ergebnis.vorschlag)
  }, [])

  // where new websites go, and a job from before (page reloaded)
  useEffect(() => {
    void werkstatt<{ websites: string }>("zuletzt")
      .then((antwort) => setWebsites(antwort.websites))
      .catch(() => undefined)
    let id: string | null = null
    try {
      id = window.localStorage.getItem(GERUEST_MERKEN)
    } catch {
      // storage blocked
    }
    if (id)
      void werkstatt<AuftragStand>("auftrag", { auftrag: id })
        .then((stand) => {
          setAuftrag(stand)
          zeigen(stand)
        })
        .catch(() => undefined)
  }, [zeigen])

  useEffect(() => {
    if (
      !auftrag ||
      (auftrag.status !== "wartet" && auftrag.status !== "laeuft")
    )
      return
    const timer = window.setTimeout(() => {
      void werkstatt<AuftragStand>("auftrag", { auftrag: auftrag.id })
        .then((stand) => {
          setAuftrag(stand)
          if (stand.status !== "wartet" && stand.status !== "laeuft")
            zeigen(stand)
        })
        .catch((caught) => {
          setAuftrag({ ...auftrag, status: "fehler" })
          setFehler(fehlerText(caught))
        })
    }, 1000)
    return () => window.clearTimeout(timer)
  }, [auftrag, zeigen])

  const merkeAuftrag = (id: string | null) => {
    try {
      if (id) window.localStorage.setItem(GERUEST_MERKEN, id)
      else window.localStorage.removeItem(GERUEST_MERKEN)
    } catch {
      // storage blocked: only for now
    }
  }
  const laeuft =
    !!auftrag && (auftrag.status === "wartet" || auftrag.status === "laeuft")
  const ordnerName = name
    .trim()
    .replace(/[^\w\- äöüÄÖÜß.,()+&]+/g, " ")
    .trim()

  const erstellen = async () => {
    setFehler(null)
    if (vorschlag) {
      void werkstatt("verwerfen", { vorschlag: vorschlag.id }).catch(
        () => undefined
      )
      setVorschlag(null)
    }
    try {
      const antwort = await werkstatt<{ auftrag: string }>("geruest", {
        name,
        beschreibung,
        seiten: ["Start", ...seiten],
        stil,
        farbe,
        ort: ort || undefined,
        modell,
      })
      merkeAuftrag(antwort.auftrag)
      setAuftrag({
        id: antwort.auftrag,
        art: "geruest",
        status: "wartet",
        schritt: "wartet auf die Grafikkarte …",
        zeichen: 0,
        denk_zeichen: 0,
        modell: modelle.find((m) => m.name === modell)?.titel ?? "",
        sekunden: 0,
      })
    } catch (caught) {
      setFehler(fehlerText(caught))
    }
  }

  const anlegen = async () => {
    if (!vorschlag) return
    setLegtAn(true)
    setFehler(null)
    try {
      const antwort = await werkstatt<{ pfad: string }>("uebernehmen", {
        vorschlag: vorschlag.id,
      })
      merkeAuftrag(null)
      setVorschlag(null)
      setAuftrag(null)
      onFertig(antwort.pfad)
    } catch (caught) {
      setFehler(fehlerText(caught))
    } finally {
      setLegtAn(false)
    }
  }

  const verwerfen = () => {
    if (vorschlag)
      void werkstatt("verwerfen", { vorschlag: vorschlag.id }).catch(
        () => undefined
      )
    merkeAuftrag(null)
    setVorschlag(null)
    setAuftrag(null)
  }

  const ortWaehlen = async () => {
    try {
      const antwort = await werkstatt<{ pfad?: string }>("ordner-waehlen", {
        start: ort || websites,
      })
      if (antwort.pfad) setOrt(antwort.pfad)
    } catch (caught) {
      setFehler(fehlerText(caught))
    }
  }

  const feld =
    "w-full rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
  return (
    <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto lg:grid-cols-[400px_minmax(0,1fr)] lg:overflow-hidden">
      <div className="flex min-h-0 flex-col gap-3 lg:overflow-y-auto lg:pr-1">
        <div className="flex flex-col gap-3 rounded-[22px] border border-white/10 bg-[#151515] p-4">
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            Name der Website
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="z. B. Fahrradwerkstatt Kette"
              maxLength={60}
              className={feld}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
            Worum geht es?
            <textarea
              value={beschreibung}
              onChange={(event) => setBeschreibung(event.target.value)}
              rows={5}
              placeholder="Wer bietet was an, für wen, was soll auf die Seite (Öffnungszeiten, Preise, Kontakt …), welche Stimmung?"
              className={cn(feld, "min-h-28 resize-y")}
            />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-foreground">
              Seiten
            </span>
            <div className="flex flex-wrap gap-1.5">
              <span className="rounded-full bg-white/15 px-3 py-1 text-xs text-foreground">
                Start
              </span>
              {WEITERE_SEITEN.map((seite) => {
                const an = seiten.includes(seite)
                return (
                  <button
                    key={seite}
                    type="button"
                    aria-pressed={an}
                    onClick={() =>
                      setSeiten((alt) =>
                        an ? alt.filter((s) => s !== seite) : [...alt, seite]
                      )
                    }
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs",
                      an
                        ? "border-primary/60 bg-primary/15 text-foreground"
                        : "border-white/10 text-q-text-secondary hover:bg-white/8 hover:text-foreground"
                    )}
                  >
                    {seite}
                  </button>
                )
              })}
            </div>
            <span className="text-[11px] text-q-text-tertiary">
              Nur „Start“: eine Seite mit Abschnitten. Jede weitere Seite
              verlängert die Wartezeit.
            </span>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-1 flex-col gap-1.5 text-sm font-semibold text-foreground">
              Stil
              <select
                value={stil}
                onChange={(event) => setStil(event.target.value)}
                className={feld}
              >
                {STILE.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-foreground">
              Hauptfarbe
              <input
                type="color"
                value={farbe}
                onChange={(event) => setFarbe(event.target.value)}
                className="h-9 w-14 cursor-pointer rounded-lg border border-white/10 bg-black/25"
              />
            </label>
          </div>
          <div className="flex flex-col gap-1 rounded-xl bg-white/[0.04] px-3 py-2 text-xs text-q-text-secondary">
            <span>Wird angelegt in:</span>
            <span className="break-all text-foreground">
              {(ort || websites || "…") + "/" + (ordnerName || "<Name>")}
            </span>
            <span className="flex gap-3">
              <button
                type="button"
                data-nur-vor-ort
                onClick={() => void ortWaehlen()}
                className="text-primary hover:underline"
              >
                Anderen Ort wählen …
              </button>
              {ort ? (
                <button
                  type="button"
                  onClick={() => setOrt("")}
                  className="text-q-text-secondary hover:underline"
                >
                  Zurück zu KI-Websites
                </button>
              ) : null}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void erstellen()}
            disabled={laeuft || !ordnerName || !beschreibung.trim() || !modell}
            className="flex items-center justify-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-black hover:brightness-110 disabled:opacity-40"
          >
            <LayoutTemplate className="size-4" />
            Grundgerüst erstellen
          </button>
          <p className="text-[11px] text-q-text-tertiary">
            Das Modell schreibt index.html, css/style.css und js/main.js – das
            dauert je nach Umfang 2 bis 6 Minuten. Erst „Anlegen“ schreibt den
            Ordner.
          </p>
        </div>
        {auftrag && auftrag.status !== "fertig" ? (
          <AuftragKarte
            auftrag={auftrag}
            onAbbrechen={() => {
              void werkstatt("abbrechen", { auftrag: auftrag.id }).catch(
                () => undefined
              )
              setAuftrag({ ...auftrag, status: "abgebrochen" })
              merkeAuftrag(null)
            }}
          />
        ) : null}
        {fehler ? (
          <p
            role="alert"
            className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200"
          >
            {fehler}
          </p>
        ) : null}
      </div>

      <section className="flex min-h-[420px] min-w-0 flex-col overflow-hidden rounded-[22px] border border-white/10 bg-[#151515]">
        {vorschlag ? (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-2">
              <span className="text-sm font-semibold text-foreground">
                Vorschau – noch nicht angelegt
              </span>
              <span className="min-w-0 flex-1 truncate text-xs text-q-text-tertiary">
                {vorschlag.dateien.map((d) => d.pfad).join(" · ")}
              </span>
              <button
                type="button"
                onClick={() => void anlegen()}
                disabled={legtAn}
                className="flex items-center gap-2 rounded-full bg-foreground px-4 py-1.5 text-sm font-semibold text-background hover:bg-foreground/85 disabled:opacity-40"
              >
                {legtAn ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Check className="size-4" />
                )}
                Anlegen
              </button>
              <button
                type="button"
                onClick={verwerfen}
                disabled={legtAn}
                className="flex items-center gap-2 rounded-full border border-white/15 px-4 py-1.5 text-sm text-foreground hover:bg-white/8 disabled:opacity-40"
              >
                <X className="size-4" />
                Verwerfen
              </button>
            </div>
            <div className="relative min-h-0 flex-1">
              <iframe
                src={`${vorschlag.vorschau}index.html`}
                title="Vorschau der neuen Website"
                // sealed off twice, see the frame of "Website bearbeiten"
                sandbox="allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock"
                referrerPolicy="no-referrer"
                className="absolute inset-0 size-full border-0 bg-white"
              />
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <LayoutTemplate className="size-8 text-q-text-tertiary" />
            <p className="max-w-sm text-sm text-q-text-secondary">
              Hier erscheint die neue Website, sobald das Modell fertig ist. Du
              siehst sie erst als Vorschau und legst sie dann mit „Anlegen“ an.
            </p>
          </div>
        )}
      </section>
    </div>
  )
}

// --- choosing the folder ---------------------------------------------------------------------------------------

function OrdnerWahl({
  oeffnet,
  fehler,
  onOeffnen,
  onWaehlen,
}: {
  oeffnet: boolean
  fehler: string | null
  onOeffnen: (pfad: string) => void
  onWaehlen: () => void
}) {
  const [pfad, setPfad] = useState("")
  const [zuletzt, setZuletzt] = useState<{ pfad: string; name: string }[]>([])
  useEffect(() => {
    void werkstatt<{ zuletzt: { pfad: string; name: string }[] }>("zuletzt")
      .then((antwort) => setZuletzt(antwort.zuletzt))
      .catch(() => undefined)
  }, [])
  return (
    <div className="flex min-h-0 flex-1 items-start justify-center overflow-y-auto">
      <div className="mt-6 flex w-full max-w-2xl flex-col gap-5 rounded-[26px] border border-white/10 bg-[#151515] p-6 shadow-[0_10px_40px_-12px_rgba(0,0,0,0.8)]">
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold text-foreground">
            Website-Ordner öffnen
          </h2>
          <p className="text-sm text-q-text-secondary">
            Der Ordner, in dem die fertige Website liegt (index.html, CSS,
            JavaScript, Bilder). Das Code-Modell liest und ändert nur Dateien in
            diesem Ordner.
          </p>
        </div>
        <button
          type="button"
          data-nur-vor-ort
          onClick={onWaehlen}
          disabled={oeffnet}
          className="flex items-center justify-center gap-2 self-start rounded-full bg-foreground px-5 py-2 text-sm font-semibold text-background hover:bg-foreground/85 disabled:opacity-40"
        >
          <FolderSearch className="size-4" />
          Ordner wählen …
        </button>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            if (pfad.trim()) onOeffnen(pfad.trim())
          }}
        >
          <input
            value={pfad}
            onChange={(event) => setPfad(event.target.value)}
            placeholder="oder Pfad einfügen, z. B. /home/hendrik/Websites/meine-seite"
            aria-label="Pfad des Website-Ordners"
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-sm text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
          />
          <button
            type="submit"
            disabled={oeffnet || !pfad.trim()}
            className="flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-foreground hover:bg-white/8 disabled:opacity-40"
          >
            {oeffnet ? <Loader2 className="size-4 animate-spin" /> : null}
            Öffnen
          </button>
        </form>
        {fehler ? (
          <p role="alert" className="text-sm text-red-300">
            {fehler}
          </p>
        ) : null}
        {zuletzt.length ? (
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold tracking-wide text-q-text-tertiary uppercase">
              Zuletzt geöffnet
            </span>
            <div className="flex flex-col gap-1">
              {zuletzt.map((eintrag) => (
                <button
                  key={eintrag.pfad}
                  type="button"
                  onClick={() => onOeffnen(eintrag.pfad)}
                  disabled={oeffnet}
                  className="flex min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-white/8 disabled:opacity-40"
                >
                  <FolderOpen className="size-4 shrink-0 text-primary" />
                  <span className="shrink-0 text-sm font-medium text-foreground">
                    {eintrag.name}
                  </span>
                  <span className="min-w-0 truncate text-xs text-q-text-tertiary">
                    {eintrag.pfad}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <ul className="flex flex-col gap-1.5 rounded-2xl bg-white/[0.04] p-4 text-sm text-q-text-secondary">
          <li className="flex gap-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            Jede Änderung siehst du erst als Vergleich und in der Vorschau –
            geschrieben wird nur mit „Übernehmen“.
          </li>
          <li className="flex gap-2">
            <History className="mt-0.5 size-4 shrink-0 text-primary" />
            Vorher kommen die alten Dateien in eine Sicherung unter
            Ergebnisse/KI-Websites/Sicherungen; „Rückgängig“ holt sie zurück.
          </li>
          <li className="flex gap-2">
            <Monitor className="mt-0.5 size-4 shrink-0 text-primary" />
            Das Modell läuft auf deiner Grafikkarte, nichts geht ins Internet.
            Es kann keine Befehle ausführen.
          </li>
        </ul>
      </div>
    </div>
  )
}

// --- the middle: preview, comparison, code ------------------------------------------------------------------------

function Mitte({
  ordner,
  ansicht,
  onAnsicht,
  vorschlag,
  mitAenderung,
  onMitAenderung,
  adresse,
  neuLaden,
  onNeuLaden,
  aktuelleSeite,
  onSeite,
  geraet,
  onGeraet,
  frameRef,
  codeDatei,
  codeInhalt,
  onCodeDatei,
}: {
  ordner: Ordner
  ansicht: "vorschau" | "vergleich" | "code"
  onAnsicht: (ansicht: "vorschau" | "vergleich" | "code") => void
  vorschlag: Vorschlag | null
  mitAenderung: boolean
  onMitAenderung: (an: boolean) => void
  adresse: string | null
  neuLaden: number
  onNeuLaden: () => void
  aktuelleSeite: string
  onSeite: (seite: string) => void
  geraet: Geraet
  onGeraet: (geraet: Geraet) => void
  frameRef: React.RefObject<HTMLIFrameElement | null>
  codeDatei: string | null
  codeInhalt: string | null
  onCodeDatei: (datei: string) => void
}) {
  const textDateien = ordner.dateien.filter((d) => d.text)
  const breite = GERAETE.find((g) => g.id === geraet)?.breite ?? "100%"
  return (
    <section className="flex min-h-[420px] min-w-0 flex-col overflow-hidden rounded-[22px] border border-white/10 bg-[#151515]">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 border-b border-white/10 px-2 py-2">
        <AnsichtKnopf
          aktiv={ansicht === "vorschau"}
          onClick={() => onAnsicht("vorschau")}
          icon={<Monitor className="size-3.5" />}
        >
          Vorschau
        </AnsichtKnopf>
        {vorschlag ? (
          <AnsichtKnopf
            aktiv={ansicht === "vergleich"}
            onClick={() => onAnsicht("vergleich")}
            icon={<FileDiff className="size-3.5" />}
          >
            Vergleich
            <span className="rounded-full bg-primary/20 px-1.5 text-[10px] text-primary">
              {vorschlag.dateien.length}
            </span>
          </AnsichtKnopf>
        ) : null}
        <AnsichtKnopf
          aktiv={ansicht === "code"}
          onClick={() => {
            if (codeDatei) onAnsicht("code")
            else {
              const erste = textDateien[0]
              if (erste) onCodeDatei(erste.pfad)
            }
          }}
          icon={<FileCode2 className="size-3.5" />}
        >
          Code
        </AnsichtKnopf>
        <div className="ml-auto flex min-w-0 items-center gap-1.5">
          {ansicht === "vorschau" ? (
            <>
              {vorschlag ? (
                <div className="flex rounded-full border border-white/10 p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => onMitAenderung(false)}
                    className={cn(
                      "rounded-full px-2.5 py-1",
                      !mitAenderung
                        ? "bg-white/15 text-foreground"
                        : "text-q-text-secondary hover:text-foreground"
                    )}
                  >
                    Vorher
                  </button>
                  <button
                    type="button"
                    onClick={() => onMitAenderung(true)}
                    className={cn(
                      "rounded-full px-2.5 py-1",
                      mitAenderung
                        ? "bg-primary text-black"
                        : "text-q-text-secondary hover:text-foreground"
                    )}
                  >
                    Mit Änderung
                  </button>
                </div>
              ) : null}
              {ordner.seiten.length > 1 ? (
                <select
                  value={
                    ordner.seiten.includes(aktuelleSeite) ? aktuelleSeite : ""
                  }
                  onChange={(event) => onSeite(event.target.value)}
                  aria-label="Seite der Website"
                  className="max-w-44 rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-xs text-foreground"
                >
                  {ordner.seiten.includes(aktuelleSeite) ? null : (
                    <option value="">{aktuelleSeite}</option>
                  )}
                  {ordner.seiten.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              ) : null}
              <div className="flex rounded-full border border-white/10 p-0.5">
                {GERAETE.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    title={g.titel}
                    aria-label={g.titel}
                    aria-pressed={geraet === g.id}
                    onClick={() => onGeraet(g.id)}
                    className={cn(
                      "flex size-7 items-center justify-center rounded-full",
                      geraet === g.id
                        ? "bg-white/15 text-foreground"
                        : "text-q-text-secondary hover:text-foreground"
                    )}
                  >
                    <g.icon className="size-3.5" />
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onNeuLaden}
                title="Vorschau neu laden"
                aria-label="Vorschau neu laden"
                className="flex size-7 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/8 hover:text-foreground"
              >
                <RefreshCw className="size-3.5" />
              </button>
              {adresse ? (
                <a
                  href={adresse}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Vorschau in einem eigenen Browser-Tab öffnen"
                  aria-label="Vorschau in einem eigenen Browser-Tab öffnen"
                  className="flex size-7 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/8 hover:text-foreground"
                >
                  <ExternalLink className="size-3.5" />
                </a>
              ) : null}
            </>
          ) : ansicht === "code" ? (
            <select
              value={codeDatei ?? ""}
              onChange={(event) => onCodeDatei(event.target.value)}
              aria-label="Datei"
              className="max-w-64 rounded-full border border-white/10 bg-black/30 px-2.5 py-1 text-xs text-foreground"
            >
              {textDateien.map((d) => (
                <option key={d.pfad} value={d.pfad}>
                  {d.pfad}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        {ansicht === "vorschau" ? (
          adresse ? (
            <div className="absolute inset-0 flex justify-center overflow-auto bg-black/40">
              <iframe
                key={`${adresse}#${neuLaden}`}
                ref={frameRef}
                src={adresse}
                title="Vorschau der Website"
                // The page runs sealed off – no access to the studio, the bridge or this PC's data: the preview
                // server sends every page with "Content-Security-Policy: sandbox", and the frame is sandboxed too
                // (also for pages one clicks through to). Claude's own built-in test browser shows such frames
                // empty; Chrome and Firefox show them.
                sandbox="allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock"
                referrerPolicy="no-referrer"
                style={{ width: breite }}
                className={cn(
                  "h-full max-w-full shrink-0 border-0 bg-white",
                  geraet !== "desktop" &&
                    "my-3 h-[calc(100%-1.5rem)] rounded-xl shadow-2xl"
                )}
              />
            </div>
          ) : (
            <p className="p-6 text-sm text-q-text-tertiary">Keine Vorschau.</p>
          )
        ) : ansicht === "vergleich" && vorschlag ? (
          <VergleichAnsicht vorschlag={vorschlag} />
        ) : (
          <CodeAnsicht datei={codeDatei} inhalt={codeInhalt} />
        )}
      </div>
    </section>
  )
}

function VergleichAnsicht({ vorschlag }: { vorschlag: Vorschlag }) {
  return (
    <div className="absolute inset-0 flex flex-col gap-4 overflow-auto p-3">
      {vorschlag.dateien.map((datei) => (
        <div
          key={datei.pfad}
          className="overflow-hidden rounded-xl border border-white/10 bg-black/30"
        >
          <div className="flex items-center gap-2 border-b border-white/10 bg-white/[0.04] px-3 py-2 text-sm">
            <FileCode2 className="size-4 text-q-text-secondary" />
            <span className="font-medium text-foreground">{datei.pfad}</span>
            {datei.neu ? (
              <span className="rounded-full bg-primary/20 px-2 text-[11px] text-primary">
                neu
              </span>
            ) : null}
            <span className="ml-auto font-mono text-xs">
              <span className="text-emerald-300">+{datei.plus}</span>{" "}
              <span className="text-red-300">−{datei.minus}</span>
            </span>
          </div>
          <div className="overflow-x-auto font-mono text-[12.5px] leading-5">
            {datei.abschnitte.map((abschnitt, i) => (
              <div key={i}>
                {i > 0 ? (
                  <div className="bg-white/[0.03] px-3 text-q-text-tertiary">
                    ⋯
                  </div>
                ) : null}
                {abschnitt.map((zeile, j) => (
                  <div
                    key={j}
                    className={cn(
                      "flex min-w-max",
                      zeile.a === "+" && "bg-emerald-500/12 text-emerald-100",
                      zeile.a === "-" && "bg-red-500/12 text-red-200"
                    )}
                  >
                    <span className="w-10 shrink-0 pr-2 text-right text-q-text-tertiary select-none">
                      {zeile.l ?? ""}
                    </span>
                    <span className="w-10 shrink-0 pr-2 text-right text-q-text-tertiary select-none">
                      {zeile.r ?? ""}
                    </span>
                    <span className="w-5 shrink-0 text-center select-none">
                      {zeile.a === " " ? "" : zeile.a === "-" ? "−" : "+"}
                    </span>
                    <span className="pr-4 whitespace-pre">{zeile.t}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function CodeAnsicht({
  datei,
  inhalt,
}: {
  datei: string | null
  inhalt: string | null
}) {
  if (!datei)
    return (
      <p className="p-6 text-sm text-q-text-tertiary">
        Keine Textdatei in diesem Ordner.
      </p>
    )
  if (inhalt === null)
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-q-text-tertiary">
        <Loader2 className="size-4 animate-spin" /> Lädt {datei} …
      </div>
    )
  const zeilen = inhalt.split("\n")
  return (
    <div className="absolute inset-0 overflow-auto bg-black/30 py-2 font-mono text-[12.5px] leading-5">
      {zeilen.map((zeile, i) => (
        <div key={i} className="flex min-w-max">
          <span className="w-12 shrink-0 pr-3 text-right text-q-text-tertiary select-none">
            {i + 1}
          </span>
          <span className="pr-4 whitespace-pre text-q-text-secondary">
            {zeile}
          </span>
        </div>
      ))}
    </div>
  )
}

// --- the right column: instruction, job, proposal, review, history -----------------------------------------------------

function AuftragFeld({
  anweisung,
  onAnweisung,
  eingabeRef,
  laeuft,
  modelle,
  modell,
  onModell,
  denken,
  onDenken,
  onAendern,
  onPruefen,
}: {
  anweisung: string
  onAnweisung: (text: string) => void
  eingabeRef: React.RefObject<HTMLTextAreaElement | null>
  laeuft: boolean
  modelle: Modell[]
  modell: string | null
  onModell: (name: string) => void
  denken: boolean
  onDenken: (an: boolean) => void
  onAendern: () => void
  onPruefen: () => void
}) {
  const installiert = modelle.filter((m) => m.installiert)
  const gewaehlt = modelle.find((m) => m.name === modell)
  return (
    <div className="flex flex-col gap-3 rounded-[22px] border border-white/10 bg-[#151515] p-3">
      <label
        htmlFor="code-werkstatt-anweisung"
        className="px-1 text-sm font-semibold text-foreground"
      >
        Was soll sich an der Website ändern?
      </label>
      <textarea
        id="code-werkstatt-anweisung"
        ref={eingabeRef}
        value={anweisung}
        onChange={(event) => onAnweisung(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            if (anweisung.trim() && !laeuft) onAendern()
          }
        }}
        rows={4}
        placeholder={`z. B. „${BEISPIELE[0]}“`}
        className="min-h-24 w-full resize-y rounded-2xl border border-white/10 bg-black/25 px-3 py-2.5 text-sm text-foreground outline-none placeholder:text-q-text-tertiary focus:border-primary/60"
      />
      <div className="flex flex-wrap gap-1.5">
        {BEISPIELE.slice(1).map((beispiel) => (
          <button
            key={beispiel}
            type="button"
            onClick={() => onAnweisung(beispiel)}
            className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-q-text-secondary hover:bg-white/8 hover:text-foreground"
          >
            {beispiel}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onAendern}
          disabled={laeuft || !anweisung.trim() || !installiert.length}
          className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-black hover:brightness-110 disabled:opacity-40"
          title="Strg + Enter"
        >
          <Wand2 className="size-4" />
          Änderung vorschlagen
        </button>
        <button
          type="button"
          onClick={onPruefen}
          disabled={laeuft || !installiert.length}
          className="flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-foreground hover:bg-white/8 disabled:opacity-40"
          title="Das Modell liest den Code und listet Fehler und Verbesserungen"
        >
          <ScanSearch className="size-4" />
          Code prüfen
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-white/10 pt-2.5 text-xs text-q-text-secondary">
        {installiert.length > 1 ? (
          <select
            value={modell ?? ""}
            onChange={(event) => onModell(event.target.value)}
            aria-label="Code-Modell"
            className="rounded-full border border-white/10 bg-black/30 px-2 py-1 text-xs text-foreground"
          >
            {installiert.map((m) => (
              <option key={m.name} value={m.name}>
                {m.titel} ({String(m.gb).replace(".", ",")} GB)
              </option>
            ))}
          </select>
        ) : (
          <span>
            {gewaehlt
              ? `${gewaehlt.titel} (lokal)`
              : modelle.length
                ? "Kein Code-Modell installiert"
                : "Modelle werden geladen …"}
          </span>
        )}
        <label className="flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            checked={denken}
            onChange={(event) => onDenken(event.target.checked)}
            className="accent-[var(--color-primary)]"
          />
          Bei Änderungen erst nachdenken (genauer, etwas langsamer)
        </label>
      </div>
      {gewaehlt ? (
        <p className="px-1 text-[11px] text-q-text-tertiary">{gewaehlt.info}</p>
      ) : null}
    </div>
  )
}

function AuftragKarte({
  auftrag,
  onAbbrechen,
}: {
  auftrag: AuftragStand
  onAbbrechen: () => void
}) {
  const laeuft = auftrag.status === "wartet" || auftrag.status === "laeuft"
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-sm">
      {laeuft ? (
        <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
      ) : (
        <X className="size-4 shrink-0 text-q-text-tertiary" />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium text-foreground">
          {auftrag.art === "pruefen"
            ? "Code prüfen"
            : auftrag.art === "geruest"
              ? "Grundgerüst"
              : "Änderung"}{" "}
          · {auftrag.modell}
        </span>
        <span className="truncate text-xs text-q-text-secondary">
          {laeuft
            ? `${auftrag.schritt} · ${auftrag.sekunden} s${auftrag.zeichen ? ` · ${auftrag.zeichen} Zeichen` : ""}`
            : auftrag.status === "abgebrochen"
              ? "Abgebrochen."
              : "Fehlgeschlagen."}
        </span>
        {laeuft && auftrag.hinweis ? (
          <span className="text-xs text-amber-300">{auftrag.hinweis}</span>
        ) : null}
      </div>
      {laeuft ? (
        <button
          type="button"
          onClick={onAbbrechen}
          title="Abbrechen"
          aria-label="Abbrechen"
          className="flex size-7 shrink-0 items-center justify-center rounded-full text-red-300 hover:bg-red-500 hover:text-black"
        >
          <Square className="size-3.5" />
        </button>
      ) : null}
    </div>
  )
}

function VorschlagKarte({
  vorschlag,
  beschaeftigt,
  onUebernehmen,
  onVerwerfen,
  onVergleich,
  onVorschau,
}: {
  vorschlag: Vorschlag
  beschaeftigt: boolean
  onUebernehmen: () => void
  onVerwerfen: () => void
  onVergleich: () => void
  onVorschau: () => void
}) {
  return (
    <div className="flex flex-col gap-3 rounded-[22px] border border-primary/40 bg-primary/[0.06] p-3">
      <div className="flex items-center gap-2">
        <Wand2 className="size-4 text-primary" />
        <span className="text-sm font-semibold text-foreground">
          Vorschlag – noch nicht übernommen
        </span>
      </div>
      {vorschlag.erklaerung ? (
        <p className="text-sm whitespace-pre-line text-q-text-secondary">
          {vorschlag.erklaerung}
        </p>
      ) : null}
      <ul className="flex flex-col gap-1">
        {vorschlag.dateien.map((datei) => (
          <li key={datei.pfad}>
            <button
              type="button"
              onClick={onVergleich}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-sm hover:bg-white/8"
            >
              <FileCode2 className="size-3.5 shrink-0 text-q-text-secondary" />
              <span className="min-w-0 flex-1 truncate text-foreground">
                {datei.pfad}
                {datei.neu ? " (neu)" : ""}
              </span>
              <span className="font-mono text-xs">
                <span className="text-emerald-300">+{datei.plus}</span>{" "}
                <span className="text-red-300">−{datei.minus}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Fehlschlaege fehler={vorschlag.fehler} />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onUebernehmen}
          disabled={beschaeftigt}
          className="flex items-center gap-2 rounded-full bg-foreground px-4 py-2 text-sm font-semibold text-background hover:bg-foreground/85 disabled:opacity-40"
        >
          {beschaeftigt ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Check className="size-4" />
          )}
          Übernehmen
        </button>
        <button
          type="button"
          onClick={onVerwerfen}
          disabled={beschaeftigt}
          className="flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-sm text-foreground hover:bg-white/8 disabled:opacity-40"
        >
          <X className="size-4" />
          Verwerfen
        </button>
        <button
          type="button"
          onClick={onVorschau}
          className="ml-auto text-xs text-primary hover:underline"
        >
          In der Vorschau ansehen
        </button>
      </div>
      <p className="text-[11px] text-q-text-tertiary">
        Beim Übernehmen werden die alten Dateien vorher gesichert – „Rückgängig“
        im Verlauf holt sie zurück.
      </p>
    </div>
  )
}

function Fehlschlaege({ fehler }: { fehler: Fehlschlag[] }) {
  if (!fehler.length) return null
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
      <span className="flex items-center gap-1.5 font-semibold">
        <TriangleAlert className="size-3.5" />
        {fehler.length === 1
          ? "Ein Teil der Änderung passte nicht"
          : `${fehler.length} Teile der Änderung passten nicht`}{" "}
        und fehlt im Vorschlag:
      </span>
      {fehler.slice(0, 5).map((f, i) => (
        <span key={i}>
          {f.datei}: {f.grund}
        </span>
      ))}
    </div>
  )
}

const SCHWERE: Record<Punkt["schwere"], string> = {
  hoch: "bg-red-400",
  mittel: "bg-amber-300",
  niedrig: "bg-sky-300",
}

function PruefungKarte({
  pruefung,
  onBeheben,
  onSchliessen,
}: {
  pruefung: Pruefung
  onBeheben: (punkt: Punkt) => void
  onSchliessen: () => void
}) {
  return (
    <Karte
      titel={`Prüfung – ${pruefung.punkte.length} ${pruefung.punkte.length === 1 ? "Punkt" : "Punkte"}`}
      onSchliessen={onSchliessen}
    >
      {pruefung.zusammenfassung ? (
        <p className="text-sm text-q-text-secondary">
          {pruefung.zusammenfassung}
        </p>
      ) : null}
      <ul className="flex flex-col gap-2">
        {pruefung.punkte.map((punkt, i) => (
          <li
            key={i}
            className="flex flex-col gap-1 rounded-xl bg-white/[0.04] px-3 py-2"
          >
            <span className="flex items-start gap-2 text-sm font-medium text-foreground">
              <span
                className={cn(
                  "mt-1.5 size-2 shrink-0 rounded-full",
                  SCHWERE[punkt.schwere]
                )}
                title={`Wichtigkeit: ${punkt.schwere}`}
              />
              {punkt.titel}
            </span>
            <span className="text-xs text-q-text-tertiary">
              {[
                punkt.datei,
                punkt.bereich,
                punkt.quelle === "Schnell-Check" ? "Schnell-Check" : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span className="text-xs text-q-text-secondary">
              {punkt.erklaerung}
            </span>
            <button
              type="button"
              onClick={() => onBeheben(punkt)}
              className="self-start text-xs font-medium text-primary hover:underline"
            >
              Beheben lassen
            </button>
          </li>
        ))}
      </ul>
    </Karte>
  )
}

function VerlaufKarte({
  verlauf,
  beschaeftigt,
  konflikt,
  onZurueck,
  onKonfliktWeg,
}: {
  verlauf: Eintrag[]
  beschaeftigt: string | null
  konflikt: {
    eintrag: string
    dateien: string[]
    wiederherstellen: boolean
  } | null
  onZurueck: (
    eintrag: string,
    wiederherstellen: boolean,
    trotzdem?: boolean
  ) => void
  onKonfliktWeg: () => void
}) {
  return (
    <Karte titel="Verlauf">
      {verlauf.length === 0 ? (
        <p className="text-xs text-q-text-tertiary">
          Noch keine übernommene Änderung. Jede Änderung erscheint hier und
          lässt sich zurücknehmen.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {verlauf.map((eintrag) => {
            const zurueck = eintrag.status === "zurueckgenommen"
            return (
              <li
                key={eintrag.id}
                className="flex flex-col gap-1 rounded-xl bg-white/[0.04] px-3 py-2"
              >
                <div className="flex items-start gap-2">
                  <span
                    className={cn(
                      "min-w-0 flex-1 text-sm",
                      zurueck
                        ? "text-q-text-tertiary line-through"
                        : "text-foreground"
                    )}
                  >
                    {eintrag.auftrag}
                  </span>
                  <button
                    type="button"
                    disabled={beschaeftigt === eintrag.id}
                    onClick={() => onZurueck(eintrag.id, zurueck)}
                    className="flex shrink-0 items-center gap-1 rounded-full border border-white/15 px-2.5 py-1 text-xs text-foreground hover:bg-white/8 disabled:opacity-40"
                  >
                    {zurueck ? (
                      <Redo2 className="size-3.5" />
                    ) : (
                      <Undo2 className="size-3.5" />
                    )}
                    {zurueck ? "Wiederherstellen" : "Rückgängig"}
                  </button>
                </div>
                <span className="text-[11px] text-q-text-tertiary">
                  {new Date(eintrag.zeit * 1000).toLocaleString("de-DE", {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}{" "}
                  · {eintrag.dateien.map((d) => d.pfad).join(", ")}
                  {zurueck ? " · zurückgenommen" : ""}
                </span>
                {konflikt?.eintrag === eintrag.id ? (
                  <div className="mt-1 flex flex-col gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 p-2 text-xs text-amber-200">
                    <span>
                      {konflikt.dateien.join(", ")}{" "}
                      {konflikt.dateien.length === 1 ? "wurde" : "wurden"} seit
                      dieser Änderung noch einmal geändert. Trotzdem{" "}
                      {konflikt.wiederherstellen
                        ? "wiederherstellen"
                        : "zurücksetzen"}
                      ? Der jetzige Stand wird vorher gesichert.
                    </span>
                    <span className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onZurueck(eintrag.id, konflikt.wiederherstellen, true)
                        }
                        className="rounded-full bg-amber-300 px-3 py-1 font-semibold text-black"
                      >
                        Trotzdem
                      </button>
                      <button
                        type="button"
                        onClick={onKonfliktWeg}
                        className="rounded-full border border-white/15 px-3 py-1 text-foreground"
                      >
                        Abbrechen
                      </button>
                    </span>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </Karte>
  )
}

// --- small parts -------------------------------------------------------------------------------------------------

function Karte({
  titel,
  onSchliessen,
  children,
}: {
  titel: string
  onSchliessen?: () => void
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-2.5 rounded-[22px] border border-white/10 bg-[#151515] p-3">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 px-1 text-sm font-semibold text-foreground">
          {titel}
        </h2>
        {onSchliessen ? (
          <button
            type="button"
            onClick={onSchliessen}
            aria-label="Schließen"
            title="Schließen"
            className="flex size-6 items-center justify-center rounded-full text-q-text-secondary hover:bg-white/8 hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>
      {children}
    </section>
  )
}

function LeisteKnopf({
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  "data-nur-vor-ort"?: boolean
}) {
  return (
    <button
      type="button"
      {...rest}
      className="flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1 text-xs text-q-text-secondary hover:bg-white/8 hover:text-foreground"
    >
      {children}
    </button>
  )
}

function AnsichtKnopf({
  aktiv,
  onClick,
  icon,
  children,
}: {
  aktiv: boolean
  onClick: () => void
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={aktiv}
      className={cn(
        "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium",
        aktiv
          ? "bg-white/15 text-foreground"
          : "text-q-text-secondary hover:bg-white/8 hover:text-foreground"
      )}
    >
      {icon}
      {children}
    </button>
  )
}
