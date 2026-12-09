"use client"

import { useState, type ReactNode } from "react"
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Globe,
  Loader2,
  MessageCircleQuestion,
  Pencil,
  Search,
  ShieldQuestion,
  SquareTerminal,
  Wrench,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { KonsoleEreignis, KonsoleFreigabe } from "@/lib/studio/claude-konsole-contract"

/* ---------- Schritte (Werkzeugaufrufe) wie in der Desktop-App: eine aufklappbare Zeile ---------- */

type Art = "befehl" | "lesen" | "bearbeiten" | "suchen" | "web" | "agent" | "sonst"
const ART: Record<string, Art> = {
  Bash: "befehl", PowerShell: "befehl",
  Read: "lesen",
  Edit: "bearbeiten", Write: "bearbeiten", MultiEdit: "bearbeiten", NotebookEdit: "bearbeiten",
  Glob: "suchen", Grep: "suchen",
  WebSearch: "web", WebFetch: "web",
  Task: "agent", Agent: "agent",
}
// Ältere Ereignisse ohne Werkzeugnamen: Art aus dem deutschen Verb raten.
function artVon(event: KonsoleEreignis): Art {
  if (event.werkzeug) return ART[event.werkzeug] ?? "sonst"
  if (event.text.startsWith("führt")) return "befehl"
  if (event.text.startsWith("liest eine Webseite") || event.text.startsWith("sucht im Web")) return "web"
  if (event.text.startsWith("liest")) return "lesen"
  if (event.text.startsWith("ändert") || event.text.startsWith("schreibt")) return "bearbeiten"
  if (event.text.startsWith("sucht")) return "suchen"
  return "sonst"
}
const SYMBOL: Record<Art, typeof Wrench> = {
  befehl: SquareTerminal, lesen: FileText, bearbeiten: Pencil, suchen: Search, web: Globe, agent: Wrench, sonst: Wrench,
}
function zusammenfassung(events: KonsoleEreignis[]) {
  const anzahl = new Map<Art, number>()
  for (const event of events) anzahl.set(artVon(event), (anzahl.get(artVon(event)) ?? 0) + 1)
  const teile: string[] = []
  const n = (art: Art) => anzahl.get(art) ?? 0
  if (n("befehl")) teile.push(n("befehl") === 1 ? "1 Befehl ausgeführt" : `${n("befehl")} Befehle ausgeführt`)
  if (n("lesen")) teile.push(n("lesen") === 1 ? "1 Datei gelesen" : `${n("lesen")} Dateien gelesen`)
  if (n("bearbeiten")) teile.push(n("bearbeiten") === 1 ? "1 Datei bearbeitet" : `${n("bearbeiten")} Dateien bearbeitet`)
  if (n("suchen")) teile.push(`${n("suchen")}× gesucht`)
  if (n("web")) teile.push(`${n("web")}× im Web`)
  if (n("agent")) teile.push(n("agent") === 1 ? "1 Hilfsagent" : `${n("agent")} Hilfsagenten`)
  if (n("sonst")) teile.push(n("sonst") === 1 ? "1 Werkzeug" : `${n("sonst")} Werkzeuge`)
  return teile.join(" · ")
}

/** Claudes Stern in Ton-Orange; dreht sich langsam, solange Claude arbeitet (wie in der Desktop-App). */
export function ClaudeStern({ laeuft = false, className = "" }: { laeuft?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 text-[var(--ck-ton,#d97757)] ${laeuft ? "motion-safe:animate-[spin_3s_linear_infinite]" : ""} ${className}`}>
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x="11" y="2" width="2" height="8" rx="1" fill="currentColor" transform={`rotate(${i * 45} 12 12)`} />
      ))}
    </svg>
  )
}

function SchrittZeile({ event, laeuft }: { event: KonsoleEreignis; laeuft: boolean }) {
  const [offen, setOffen] = useState(false)
  const Symbol = SYMBOL[artVon(event)]
  const lang = (event.detail?.length ?? 0) > 70 || event.detail?.includes("\n")
  return (
    <li className="min-w-0">
      <button
        type="button"
        disabled={!lang}
        aria-expanded={lang ? offen : undefined}
        onClick={() => setOffen(!offen)}
        className="group flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px] transition-colors enabled:hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:outline-[var(--ck-ton,#d97757)] disabled:cursor-default"
      >
        {laeuft
          ? <Loader2 aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground motion-safe:animate-spin" />
          : <Symbol aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />}
        <span className="shrink-0 font-medium text-foreground/90">{event.werkzeug ?? event.text}</span>
        {event.detail && <span title={event.detail} className="min-w-0 flex-1 truncate font-mono text-[12px] text-muted-foreground">{event.detail}</span>}
        {lang && <ChevronRight aria-hidden="true" className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${offen ? "rotate-90" : ""}`} />}
      </button>
      {offen && event.detail && (
        <pre className="mt-1 mb-1.5 ml-7 max-h-60 overflow-auto rounded-lg border border-white/[0.08] bg-black/25 px-3 py-2 font-mono text-[12px] leading-5 break-all whitespace-pre-wrap text-foreground/85">{event.detail}</pre>
      )}
    </li>
  )
}

/** Werkzeugaufrufe wie im Code-Tab der Desktop-App: eine Zusammenfassungszeile, aufklappbar zu einzelnen Zeilen. */
export function SchrittGruppe({ events, aktiv }: { events: KonsoleEreignis[]; aktiv: boolean }) {
  const [offen, setOffen] = useState(false)
  const letzter = events.at(-1)
  return (
    <div className="-mx-1.5 leading-5">
      <button
        type="button"
        aria-expanded={offen}
        onClick={() => setOffen(!offen)}
        className="flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 text-[13px] text-muted-foreground transition-colors hover:bg-white/[0.04] hover:text-foreground focus-visible:outline-2 focus-visible:outline-[var(--ck-ton,#d97757)]"
      >
        {aktiv && <ClaudeStern laeuft className="size-3.5" />}
        <span className="truncate">{zusammenfassung(events)}</span>
        <ChevronRight aria-hidden="true" className={`size-3.5 shrink-0 transition-transform ${offen ? "rotate-90" : ""}`} />
      </button>
      {offen ? (
        <ol className="mt-0.5 space-y-px">
          {events.map((event, i) => <SchrittZeile key={i} event={event} laeuft={aktiv && i === events.length - 1} />)}
        </ol>
      ) : aktiv && letzter ? (
        <ol className="mt-0.5"><SchrittZeile event={letzter} laeuft /></ol>
      ) : null}
    </div>
  )
}

/** Teilt die Ereignisse einer Antwort in Blöcke: Text, Hinweise und zusammengefasste Schrittgruppen. */
export type Block =
  | { art: "text"; text: string }
  | { art: "hinweis" | "fehler"; text: string }
  | { art: "schritte"; events: KonsoleEreignis[] }
export function bloecke(events: KonsoleEreignis[]): Block[] {
  const out: Block[] = []
  for (const event of events) {
    const last = out.at(-1)
    if (event.art === "werkzeug") {
      if (last?.art === "schritte") last.events.push(event)
      else out.push({ art: "schritte", events: [event] })
    } else if (event.art === "text") {
      // Leere Textstücke zwischen zwei Werkzeugen sollen die Gruppe nicht zerreißen.
      if (!event.text.trim() && last?.art === "schritte") continue
      if (last?.art === "text") last.text += event.text
      else out.push({ art: "text", text: event.text })
    } else out.push({ art: event.art, text: event.text })
  }
  return out
}

/* ---------- Karten für Rückfragen und Freigaben ---------- */

function Karte({ symbol, titel, children }: { symbol: ReactNode; titel: string; children: ReactNode }) {
  return (
    <section role="alert" className="rounded-2xl border border-white/10 bg-[var(--ck-feld,#30302e)] p-4 text-sm shadow-[0_4px_24px_rgba(0,0,0,0.25)]">
      <h2 className="mb-3 flex items-center gap-2 font-medium">
        {symbol}
        {titel}
      </h2>
      {children}
    </section>
  )
}

export function FrageKarte({
  item,
  disabled,
  onAntwort,
}: {
  item: KonsoleFreigabe
  disabled: boolean
  onAntwort: (antworten: Record<string, string> | null) => void
}) {
  const fragen = item.fragen ?? []
  const [wahl, setWahl] = useState<Record<string, string[]>>({})
  const [eigen, setEigen] = useState<Record<string, string>>({})
  // Eine einzelne Frage mit Einfachauswahl wird mit einem Klick beantwortet, wie in der Desktop-App.
  const direkt = fragen.length === 1 && !fragen[0].mehrfach
  const antworten = () =>
    Object.fromEntries(
      fragen.flatMap((frage) => {
        const text = eigen[frage.frage]?.trim() || (wahl[frage.frage] ?? []).join(", ")
        return text ? [[frage.frage, text]] : []
      })
    )
  const vollstaendig = fragen.every((frage) => eigen[frage.frage]?.trim() || wahl[frage.frage]?.length)
  return (
    <Karte symbol={<MessageCircleQuestion aria-hidden="true" className="size-4 text-sky-300" />} titel="Claude fragt dich">
      <div className="space-y-4">
        {fragen.map((frage) => (
          <fieldset key={frage.frage} className="space-y-2">
            <legend className="space-y-1">
              {frage.kopf && (
                <span className="mr-2 inline-block rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-muted-foreground">
                  {frage.kopf}
                </span>
              )}
              <span className="whitespace-pre-wrap">{frage.frage}</span>
            </legend>
            <div className="flex flex-wrap gap-2">
              {frage.optionen.map((option) => {
                const aktiv = wahl[frage.frage]?.includes(option.label) ?? false
                return (
                  <Button
                    key={option.label}
                    variant="outline"
                    size="sm"
                    disabled={disabled}
                    aria-pressed={aktiv}
                    title={option.beschreibung}
                    className={aktiv ? "border-white/60 bg-white/15" : ""}
                    onClick={() => {
                      if (direkt) return onAntwort({ [frage.frage]: option.label })
                      setWahl((before) => {
                        const bisher = before[frage.frage] ?? []
                        const next = frage.mehrfach
                          ? bisher.includes(option.label) ? bisher.filter((label) => label !== option.label) : [...bisher, option.label]
                          : [option.label]
                        return { ...before, [frage.frage]: next }
                      })
                    }}
                  >
                    {option.label}
                  </Button>
                )
              })}
            </div>
            {frage.optionen.some((option) => option.beschreibung) && (
              <ul className="space-y-0.5 text-xs text-muted-foreground">
                {frage.optionen.filter((option) => option.beschreibung).map((option) => (
                  <li key={option.label}><span className="text-foreground/80">{option.label}:</span> {option.beschreibung}</li>
                ))}
              </ul>
            )}
            <input
              aria-label={`Eigene Antwort: ${frage.frage}`}
              placeholder="Andere Antwort …"
              value={eigen[frage.frage] ?? ""}
              disabled={disabled}
              onChange={(event) => setEigen((before) => ({ ...before, [frage.frage]: event.target.value }))}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing && (direkt ? eigen[frage.frage]?.trim() : vollstaendig)) {
                  event.preventDefault()
                  onAntwort(antworten())
                }
              }}
              className="h-8 w-full rounded-md border border-white/10 bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </fieldset>
        ))}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onAntwort(null)}>
            Überspringen
          </Button>
          {(!direkt || eigen[fragen[0]?.frage]?.trim()) && (
            <Button variant="outline" size="sm" disabled={disabled || !vollstaendig} onClick={() => onAntwort(antworten())}>
              Antworten
            </Button>
          )}
        </div>
      </div>
    </Karte>
  )
}

export function FreigabeKarte({
  item,
  disabled,
  onEntscheidung,
}: {
  item: KonsoleFreigabe
  disabled: boolean
  onEntscheidung: (erlauben: boolean) => void
}) {
  return (
    <Karte symbol={<ShieldQuestion aria-hidden="true" className="size-4 text-amber-300" />} titel={`Claude möchte ${item.werkzeug} verwenden`}>
      <pre className="max-h-48 overflow-auto rounded-lg border border-white/[0.08] bg-black/25 px-3 py-2 font-mono text-xs leading-5 break-all whitespace-pre-wrap">{item.befehl}</pre>
      <div className="mt-3 flex justify-end gap-2">
        <Button variant="ghost" size="sm" disabled={disabled} onClick={() => onEntscheidung(false)}>
          Ablehnen
        </Button>
        <Button size="sm" className="bg-[var(--ck-ton,#d97757)] text-white hover:bg-[var(--ck-ton-hell,#e38b6d)]" disabled={disabled} onClick={() => onEntscheidung(true)}>
          Einmal erlauben
        </Button>
      </div>
    </Karte>
  )
}

/* ---------- Kleine Auswahl unter dem Eingabefeld (Modell · Denken · Modus) ---------- */

export function KleineWahl({
  titel,
  value,
  onChange,
  disabled,
  items,
}: {
  titel: string
  value: string
  onChange: (value: string) => void
  disabled: boolean
  items: { value: string; label: string; beschreibung?: string }[]
}) {
  return (
    <Select value={value} onValueChange={(next) => { if (next) onChange(next) }} disabled={disabled} items={items}>
      <SelectTrigger
        bare
        aria-label={titel}
        title={titel}
        className="flex h-7 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-white/60 disabled:opacity-50"
      >
        <SelectValue />
        <ChevronDown aria-hidden="true" className="size-3" />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value} title={item.beschreibung}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/* ---------- Abschnitt im rechten Seitenmenü ---------- */

export function Abschnitt({ titel, rechts, children }: { titel: string; rechts?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-b border-white/[0.06] py-4 first:pt-1 last:border-b-0">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-medium tracking-wide text-muted-foreground">{titel}</h2>
        {rechts}
      </div>
      {children}
    </section>
  )
}
