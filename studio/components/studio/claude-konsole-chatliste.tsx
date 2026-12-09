"use client"

import { MessageSquare, PanelLeftClose, SquarePen } from "lucide-react"

import type { KonsoleChat } from "@/lib/studio/claude-konsole-contract"

/** Kurze Zeitangabe wie in der Desktop-App: heute Uhrzeit, sonst Tag und Monat. */
function wann(datum: string) {
  const zeit = new Date(datum)
  if (Number.isNaN(zeit.getTime())) return ""
  const heute = new Date()
  return zeit.toDateString() === heute.toDateString()
    ? zeit.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
    : zeit.toLocaleDateString("de-DE", { day: "numeric", month: "short" })
}

/** Linke Seitenleiste mit allen Chats, aufgebaut wie die Sitzungsliste im Code-Tab der Claude-Desktop-App. */
export function KonsoleChatliste({
  chats,
  aktiv,
  gesperrt,
  laeuft,
  onWahl,
  onNeu,
  onSchliessen,
}: {
  chats: { studio: KonsoleChat[]; konsole: KonsoleChat[] }
  /** `${quelle}:${id}` des offenen Chats */
  aktiv: string | null
  gesperrt: boolean
  laeuft: boolean
  onWahl: (chat: KonsoleChat) => void
  onNeu: () => void
  onSchliessen: () => void
}) {
  const gruppe = (titel: string, liste: KonsoleChat[], leer: string) => (
    <section className="mt-4">
      <h2 className="px-2 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground">{titel}</h2>
      {!liste.length && <p className="px-2 py-1 text-xs text-muted-foreground/70">{leer}</p>}
      <ul className="space-y-px">
        {liste.map((chat) => {
          const wert = `${chat.quelle}:${chat.id}`
          const offen = wert === aktiv
          return (
            <li key={wert}>
              <button
                type="button"
                disabled={gesperrt && !offen}
                aria-current={offen ? "page" : undefined}
                title={gesperrt && !offen ? "Chatwechsel erst nach Ende der laufenden Anfrage" : chat.titel}
                onClick={() => { if (!offen) onWahl(chat) }}
                className={`group flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--ck-ton)] disabled:cursor-not-allowed disabled:opacity-50 ${offen ? "bg-white/[0.08] text-foreground" : "text-foreground/80 hover:bg-white/[0.05] hover:text-foreground"}`}
              >
                {offen && laeuft
                  ? <span aria-label="Läuft" className="size-1.5 shrink-0 rounded-full bg-[var(--ck-ton)] motion-safe:animate-pulse" />
                  : <span aria-hidden="true" className="size-1.5 shrink-0" />}
                <span className="min-w-0 flex-1 truncate">{chat.titel || "Ohne Titel"}</span>
                <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{wann(chat.datum)}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
  return (
    <nav aria-label="Chats" className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-1 px-2">
        <span className="flex min-w-0 flex-1 items-center gap-2 px-1 text-sm font-medium">
          <MessageSquare aria-hidden="true" className="size-4 text-[var(--ck-ton)]" />
          Claude-Konsole
        </span>
        <button
          type="button"
          aria-label="Chatliste schließen"
          title="Chatliste schließen"
          onClick={onSchliessen}
          className="grid size-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-foreground focus-visible:outline-2 focus-visible:outline-[var(--ck-ton)]"
        >
          <PanelLeftClose aria-hidden="true" className="size-4" />
        </button>
      </div>
      <div className="px-2">
        <button
          type="button"
          disabled={gesperrt}
          onClick={onNeu}
          title={gesperrt ? "Neuer Chat erst nach Ende der laufenden Anfrage" : "Neuen Chat beginnen"}
          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] text-foreground/90 transition-colors hover:bg-white/[0.06] focus-visible:outline-2 focus-visible:outline-[var(--ck-ton)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <SquarePen aria-hidden="true" className="size-4 text-muted-foreground" />
          Neuer Chat
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {gruppe("Konsolen-Chats", chats.konsole, "Noch keine gespeicherten Chats")}
        {gruppe("Aus dem KI-Studio · als Kopie", chats.studio, "Keine lokalen Projekt-Chats gefunden")}
      </div>
    </nav>
  )
}
