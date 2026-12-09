/* eslint-disable @next/next/no-img-element */
"use client"

import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react"
import { cn } from "cn"
import { Check, ChevronUp, Eye, HardDrive, Loader2, Monitor, Server } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  kisteDetails,
  KisteGpuKurve,
  TON_FARBE,
  type Anwesenheit,
  type GpuPunkt,
} from "@/components/studio/kiste-gpu-kurve"
import type { Karte } from "@/components/studio/karte-hinweis"
import { useRolle } from "@/lib/studio/use-fernansicht"
import { useVivixGuthaben } from "@/lib/studio/use-vivix-guthaben"
import { VivixMenuZeile, VivixSchluesselDialog } from "@/components/studio/vivix-schluessel"
import { AUF_KISTE, PC_STUDIO } from "@/lib/studio/zugang-namen"

type Verbindung = { dot: string; text: string; tone: string; detail: string }

type KisteStatus = {
  ok?: boolean
  erreichbar?: boolean
  tunnel?: boolean
  fehler?: string
  kiste?: {
    dienste?: Record<string, string>
    zuschauer?: string
    gpu_verlauf?: GpuPunkt[]
    zeit?: number
    anwesenheit?: Anwesenheit | null
    karte?: Karte
  }
}

const ZUSCHAUER_TEXT: Record<string, string> = {
  offen: "offen",
  startet: "öffnet sich …",
  gesperrt: "Bildschirm gesperrt",
  abgemeldet: "dort nicht angemeldet",
  aus: "zu",
  fehler: "ließ sich nicht öffnen",
}

/** So lange darf die Maus weg sein (zur Seite, nach oben), bevor das Menü sanft verblasst. */
const WEG_MS = 1000
/** Während das Menü offen ist, den Zustand von kiste so oft neu holen (der Verlauf hat je 30 s einen Punkt). */
const NEU_MS = 30_000
const AUFGEKLAPPT_KEY = "ki-umschalt-details"

// Letzter Stand bleibt zwischen zwei Öffnungen erhalten: die Kurve ist sofort da, der neue Stand kommt nach.
let letzterStand: KisteStatus | null = null

/**
 * Fuß der Seitenleiste: das Symbol öffnet wie bisher die Speichereinstellungen und App-Symbole, der Name
 * („Dieser PC“ bzw. „KI-Kiste“) klappt ein Menü nach oben auf, um zwischen dem Studio hier und dem auf dem
 * Labor-PC kiste zu wechseln. Bei eingeklappter Leiste öffnet das Symbol das Menü (mit Speichereinstellungen).
 *
 * Im Menü (hier und im Studio auf kiste): die Grafikkarte von kiste in der letzten Stunde als Kurve. Die Texte
 * dazu (Jetzt/Spitze, wer dort rechnet, Einschätzung) klappen über den Keil nach oben auf. Geht die Maus vom Menü
 * weg, bleibt es noch eine Sekunde und verblasst dann sanft; kommt sie in der Sekunde zurück, bleibt es offen.
 */
export function PcWechsler({
  collapsed,
  symbolSrc,
  verbindung,
  onOpenStorage,
  onVivix,
  vivixAktiv = false,
  onPc,
  action,
}: {
  collapsed: boolean
  symbolSrc: string
  verbindung: Verbindung
  onOpenStorage: () => void
  /** Vivix-Cloud (Hendrik 08.12.2026): öffnet Vivix → Video; fehlt auf kiste */
  onVivix?: () => void
  /** Vivix-Cloud ist gerade gewählt: unten steht „Vivix-Cloud“ und grün „API“ statt „Dieser PC“ und „lokal“ */
  vivixAktiv?: boolean
  /** zurück zu den Bereichen dieses PCs (wenn Vivix-Cloud gewählt ist) */
  onPc?: () => void
  action?: ReactNode
}) {
  const rolle = useRolle()
  const vivix = useVivixGuthaben(Boolean(onVivix))
  const name = AUF_KISTE ? "KI-Kiste" : vivixAktiv ? "Vivix-Cloud" : "Dieser PC"
  // Über SSH verbunden (Hendriks PC oder Video01 über den Tunnel): statt „lokal“ steht dort „SSH“
  const anzeige: Verbindung =
    AUF_KISTE && rolle === "fern" && verbindung.text === "lokal"
      ? {
          ...verbindung,
          text: "SSH",
          detail: "Per SSH mit KI-Kiste verbunden – alles rechnet auf KI-Kiste.",
        }
      : AUF_KISTE && rolle === "video01" && verbindung.text === "lokal"
        ? {
            ...verbindung,
            text: "Video 01",
            detail: "Von Video 01 über den SSH-Tunnel verbunden – alles rechnet auf KI-Kiste.",
          }
      : vivixAktiv
        ? {
            ...verbindung,
            text: "API",
            tone: "text-primary",
            detail: "Vivix-Cloud über die API – rechnet bei Vivix und kostet Vivix-Guthaben.",
          }
        : verbindung
  const [offen, setOffen] = useState(false)
  const [sanft, setSanft] = useState(false)
  const [kiste, setKiste] = useState<KisteStatus | null>(letzterStand)
  const [kisteFehler, setKisteFehler] = useState(false)
  const [zuschauer, setZuschauer] = useState<string | null>(null)
  const [verbindet, setVerbindet] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const [aufgeklappt, setAufgeklappt] = useState(false)
  const [schluesselDialog, setSchluesselDialog] = useState(false)
  const wegTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Auf kiste darf nur die Fernansicht und wer davor sitzt den Zustand abfragen (nicht das Zuschauerfenster).
  const kurveZeigen =
    !AUF_KISTE || rolle === "fern" || rolle === "vor-ort" || rolle === "video01"

  const umklappen = () => {
    setAufgeklappt((alt) => {
      try {
        window.localStorage.setItem(AUFGEKLAPPT_KEY, alt ? "0" : "1")
      } catch {
        // nur Bequemlichkeit
      }
      return !alt
    })
  }

  const kisteLaden = useCallback(() => {
    void fetch("/api/kiste", { cache: "no-store" })
      .then((r) => r.json() as Promise<KisteStatus>)
      .then((d) => {
        // nicht erreichbar: die alte Kurve behalten (als „älter“ markiert), Status aber neu
        const verlauf = d.kiste?.gpu_verlauf ?? letzterStand?.kiste?.gpu_verlauf
        letzterStand = d.kiste?.gpu_verlauf ? d : { ...d, kiste: { ...d.kiste, gpu_verlauf: verlauf } }
        setKiste(letzterStand)
        setKisteFehler(!d.ok || !d.erreichbar)
      })
      .catch(() => {
        setKiste((alt) => ({ ...alt, ok: false, fehler: "keine Antwort" }))
        setKisteFehler(true)
      })
  }, [])

  // offen: alle 30 s nachladen
  useEffect(() => {
    if (!offen || !kurveZeigen) return
    const id = setInterval(kisteLaden, NEU_MS)
    return () => clearInterval(id)
  }, [offen, kurveZeigen, kisteLaden])

  const halten = () => {
    if (wegTimer.current) clearTimeout(wegTimer.current)
    wegTimer.current = null
  }

  const weg = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || !offen) return
    halten()
    wegTimer.current = setTimeout(() => {
      wegTimer.current = null
      setSanft(true)
      setOffen(false)
    }, WEG_MS)
  }

  useEffect(() => halten, [])

  const beimOeffnen = (jetztOffen: boolean) => {
    halten()
    setOffen(jetztOffen)
    if (!jetztOffen) return
    setSanft(false)
    setFehler(null)
    try {
      setAufgeklappt(window.localStorage.getItem(AUFGEKLAPPT_KEY) === "1")
    } catch {
      // ohne Speicher eben zugeklappt
    }
    if (kurveZeigen) kisteLaden()
    if (AUF_KISTE && rolle === "fern") {
      void fetch("/api/spiegel?status=1", { cache: "no-store" })
        .then((r) => r.json() as Promise<{ zuschauer?: string }>)
        .then((d) => setZuschauer(d.zuschauer ?? null))
        .catch(() => setZuschauer(null))
    }
  }

  const zurKiste = async () => {
    setVerbindet(true)
    setFehler(null)
    try {
      const antwort = await fetch("/api/kiste", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ aktion: "verbinden" }),
      })
      const daten = (await antwort.json()) as { ok?: boolean; url?: string; fehler?: string }
      if (daten.ok && daten.url) {
        // eine andere Adresse: das Studio auf kiste
        window.location.assign(daten.url)
        return
      }
      setFehler(daten.fehler ?? "kiste ist gerade nicht erreichbar.")
    } catch {
      setFehler("kiste ist gerade nicht erreichbar.")
    }
    setVerbindet(false)
  }

  const zumPc = () => {
    navigator.sendBeacon("/api/spiegel", JSON.stringify({ art: "ende" }))
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`${PC_STUDIO}/`)
  }

  const kisteText = verbindet
    ? "verbinde …"
    : AUF_KISTE
      ? null
      : kiste === null
        ? "prüfe …"
        : !kiste.ok || !kiste.erreichbar
          ? "nicht erreichbar"
          : kiste.kiste?.dienste?.["ki-studio-web"] === "active"
            ? "läuft"
            : "bereit"

  const punkte = kiste?.kiste?.gpu_verlauf ?? []
  // Zeitpunkt der Messung auf kiste (ohne ihn: der letzte Punkt)
  const jetzt = kiste?.kiste?.zeit ?? punkte[punkte.length - 1]?.t ?? 0
  const { einschaetzung, zeilen } = kisteDetails(punkte, kiste?.kiste?.anwesenheit, kisteFehler, jetzt)

  const symbol = (
    <span className="relative flex size-6 items-center justify-center">
      <img src={symbolSrc} alt="" className="size-6 rounded-md object-contain" />
      <span
        className={cn(
          "absolute -top-0.5 -right-0.5 size-2 rounded-full ring-2 ring-sidebar",
          anzeige.dot
        )}
        aria-hidden
      />
    </span>
  )

  const gpuBereich = kurveZeigen ? (
    <div className="group/gpu px-2 pt-0.5 pb-1">
        {/* Zusatzinfos: klappen über der Überschrift nach oben auf */}
        <div
          className={cn(
            "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
            aufgeklappt && zeilen.length ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
          )}
          aria-hidden={!aufgeklappt}
        >
          <div className="min-h-0 overflow-hidden">
            <div className="flex max-w-72 flex-col gap-1 pb-2 text-xs leading-snug">
              {einschaetzung ? (
                <p className={cn("font-semibold", einschaetzung.ton && TON_FARBE[einschaetzung.ton])}>
                  {einschaetzung.text}
                </p>
              ) : null}
              {zeilen.map((z, i) => (
                <p
                  key={i}
                  className={cn(
                    z.ton ? TON_FARBE[z.ton] : "text-foreground/85",
                    z.klein && "text-[11px]"
                  )}
                >
                  {z.text}
                </p>
              ))}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={umklappen}
          aria-expanded={aufgeklappt}
          title={einschaetzung?.text ?? undefined}
          className="flex w-full items-center gap-2 rounded-md py-1 text-left text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              einschaetzung?.ton === "gut"
                ? "bg-[#5fdc8a]"
                : einschaetzung?.ton === "da"
                  ? "bg-[#ffb347]"
                  : einschaetzung?.ton === "ki"
                    ? "bg-[#ff7a6e]"
                    : "bg-[#9aa3ad]"
            )}
            aria-hidden
          />
          <span className="flex-1">Grafikkarte kiste, letzte Stunde</span>
          <ChevronUp
            className={cn(
              "size-4 opacity-50 transition-[transform,opacity] duration-300 group-hover/gpu:opacity-100",
              aufgeklappt && "rotate-180"
            )}
            aria-label={aufgeklappt ? "Infos zuklappen" : "Infos aufklappen"}
          />
        </button>
        {kiste?.kiste?.karte ? (
          <p
            className={
              "pb-1 text-xs " +
              (kiste.kiste.karte.frei ? "text-muted-foreground" : "font-medium text-amber-600")
            }
          >
            {kiste.kiste.karte.text}
          </p>
        ) : null}
        {punkte.length ? (
          <KisteGpuKurve punkte={punkte} jetzt={jetzt} />
        ) : (
          <p className="py-1 text-xs text-muted-foreground">
            {kiste === null
              ? "Frage kiste …"
              : kisteFehler
                ? "kiste ist gerade nicht erreichbar."
                : "Noch keine Messwerte – der Verlauf füllt sich alle 30 Sekunden."}
          </p>
        )}
    </div>
  ) : null

  const menue = (
    <DropdownMenuContent
      side="top"
      align="start"
      sideOffset={8}
      className={cn(
        "min-w-80",
        sanft && "[&[data-ending-style]]:duration-700 [&[data-ending-style]]:ease-out"
      )}
      onPointerEnter={halten}
      onPointerLeave={weg}
    >
      {/* Hendrik 08.12.2026: oben die Grafikkarte von kiste, unten (nah am Fuß) die Auswahl des Studios */}
      {gpuBereich}
      {AUF_KISTE && rolle === "fern" ? (
        <div className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground">
          <Eye className="size-4" />
          Zuschauerfenster auf kiste: {zuschauer ? (ZUSCHAUER_TEXT[zuschauer] ?? zuschauer) : "…"}
        </div>
      ) : null}
      {AUF_KISTE && rolle === "vor-ort" ? (
        <p className="max-w-72 px-2 py-1 text-xs text-muted-foreground">
          Hier am Bildschirm von kiste. Die Fernansicht öffnet Hendrik im Studio auf seinem PC.
        </p>
      ) : null}
      {collapsed ? (
        <DropdownMenuItem onClick={onOpenStorage}>
          <HardDrive /> Speichereinstellungen
        </DropdownMenuItem>
      ) : null}
      {kurveZeigen || collapsed || AUF_KISTE ? <DropdownMenuSeparator /> : null}
      <div className="px-2 pt-1 pb-1.5 text-xs text-muted-foreground">Studio auf</div>
      {AUF_KISTE && rolle !== "fern" ? null : (
        <DropdownMenuItem onClick={AUF_KISTE ? zumPc : vivixAktiv ? onPc : undefined}>
          <Monitor /> Dieser PC
          {!AUF_KISTE && !vivixAktiv ? <Check className="ml-auto size-4 text-primary" /> : null}
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        closeOnClick={AUF_KISTE}
        disabled={verbindet}
        onClick={AUF_KISTE ? undefined : () => void zurKiste()}
      >
        {verbindet ? <Loader2 className="animate-spin" /> : <Server />} KI-Kiste
        {AUF_KISTE ? (
          <Check className="ml-auto size-4 text-primary" />
        ) : (
          <span
            className={cn(
              "ml-auto text-xs",
              kisteText === "nicht erreichbar" ? "text-red-300" : "text-muted-foreground"
            )}
          >
            {kisteText}
          </span>
        )}
      </DropdownMenuItem>
      {onVivix ? (
        <VivixMenuZeile
          vivix={vivix}
          aktiv={vivixAktiv}
          onVivix={onVivix}
          onHinzufuegen={() => {
            setOffen(false)
            setSchluesselDialog(true)
          }}
        />
      ) : null}
      {fehler ? <p className="max-w-72 px-2 py-1 text-xs text-red-300">{fehler}</p> : null}
    </DropdownMenuContent>
  )

  if (collapsed)
    return (
      <div className="pt-2" title={`${name} – ${anzeige.detail}`}>
        <DropdownMenu open={offen} onOpenChange={beimOeffnen}>
          <DropdownMenuTrigger
            aria-label={`${name}: Studio wechseln oder Speichereinstellungen`}
            onPointerEnter={halten}
            onPointerLeave={weg}
            className="flex h-9 w-full items-center justify-center rounded-lg transition-transform duration-200 hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {symbol}
          </DropdownMenuTrigger>
          {menue}
        </DropdownMenu>
        <VivixSchluesselDialog open={schluesselDialog} onOpenChange={setSchluesselDialog} />
      </div>
    )

  return (
    <div className="pt-2" title={anzeige.detail}>
      <div className="group relative flex h-9 items-center gap-2.5 rounded-lg px-1.5 text-sm text-muted-foreground transition-colors hover:bg-white/5">
        <button
          type="button"
          onClick={onOpenStorage}
          aria-label={`${name} – App-Symbol und Speichereinstellungen`}
          title="App-Symbol und Speichereinstellungen"
          className="relative shrink-0 rounded-md transition-transform duration-200 hover:scale-115 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {symbol}
        </button>
        <DropdownMenu open={offen} onOpenChange={beimOeffnen}>
          <DropdownMenuTrigger
            aria-label={`${name} – Studio wechseln`}
            onPointerEnter={halten}
            onPointerLeave={weg}
            className="min-w-0 flex-1 truncate rounded-md text-left font-medium text-muted-foreground transition-[color,text-shadow] duration-200 hover:text-white hover:[text-shadow:0_0_10px_rgba(255,255,255,0.85)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none data-[popup-open]:text-white"
          >
            {name}
          </DropdownMenuTrigger>
          {menue}
        </DropdownMenu>
        <span
          className={cn(
            "pointer-events-none text-xs tabular-nums",
            anzeige.tone,
            action && "group-focus-within:hidden group-hover:hidden"
          )}
        >
          {anzeige.text}
        </span>
        {action ? (
          <span className="hidden group-focus-within:inline-flex group-hover:inline-flex">
            {action}
          </span>
        ) : null}
      </div>
      <VivixSchluesselDialog open={schluesselDialog} onOpenChange={setSchluesselDialog} />
    </div>
  )
}
