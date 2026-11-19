"use client"

import { useEffect, useState } from "react"
import { ExternalLink, Monitor, RotateCw, Smartphone, Tablet, X } from "lucide-react"

import { Button, buttonVariants } from "@/components/ui/button"
import type { KonsoleVorschau } from "@/lib/studio/claude-konsole-contract"
import { KleineWahl } from "./claude-konsole-teile"

const GERAETE = [
  { id: "desktop", titel: "Desktop (volle Breite)", breite: "100%", icon: Monitor },
  { id: "tablet", titel: "Tablet (820 px)", breite: "820px", icon: Tablet },
  { id: "handy", titel: "Handy (390 px)", breite: "390px", icon: Smartphone },
] as const

/**
 * Website-Vorschau des Projektordners (wie früher im Bereich „Code“): die Seite läuft abgeschottet
 * auf einem eigenen lokalen Port und kommt weder an das Studio noch an dessen API.
 */
export function KonsoleVorschauFenster({
  ordner,
  neuLaden,
  laden,
  onSchliessen,
}: {
  ordner: string
  /** Steigt nach jeder fertigen Anfrage: dann Seitenliste und Vorschau neu laden. */
  neuLaden: number
  laden: (ordner: string) => Promise<KonsoleVorschau>
  onSchliessen: () => void
}) {
  const [daten, setDaten] = useState<KonsoleVorschau | null>(null)
  const [seite, setSeite] = useState("")
  const [geraet, setGeraet] = useState<(typeof GERAETE)[number]["id"]>("desktop")
  const [zaehler, setZaehler] = useState(0)
  const [fehler, setFehler] = useState<string | null>(null)
  // „Neu laden“ holt auch die Seitenliste neu (neue Seiten erscheinen sofort).
  const [holen, setHolen] = useState(0)

  useEffect(() => {
    let aktuell = true
    laden(ordner)
      .then((next) => {
        if (!aktuell) return
        setDaten(next)
        setFehler(null)
        setSeite((bisher) => (next.seiten.includes(bisher) ? bisher : (next.seiten[0] ?? "")))
        setZaehler((n) => n + 1)
      })
      .catch((error: unknown) => {
        if (aktuell) setFehler(error instanceof Error ? error.message : "Die Vorschau konnte nicht starten.")
      })
    return () => {
      aktuell = false
    }
  }, [ordner, neuLaden, laden, holen])

  const adresse = daten && seite ? daten.url + seite.split("/").map(encodeURIComponent).join("/") : null
  const breite = GERAETE.find((item) => item.id === geraet)!.breite
  return (
    <section aria-label="Website-Vorschau" className="flex min-h-0 min-w-0 flex-1 flex-col border-l border-white/10 bg-[#101010]">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b border-white/10 px-2">
        {daten?.seiten.length ? (
          <KleineWahl titel="Seite" value={seite} onChange={setSeite} disabled={false} items={daten.seiten.map((value) => ({ value, label: value }))} />
        ) : (
          <span className="px-2 text-xs text-muted-foreground">Vorschau</span>
        )}
        <div className="ml-auto flex items-center gap-0.5" role="group" aria-label="Breite der Vorschau">
          {GERAETE.map((item) => (
            <Button key={item.id} variant="ghost" size="icon-sm" aria-pressed={geraet === item.id} aria-label={item.titel} title={item.titel}
              className={geraet === item.id ? "bg-white/10" : ""} onClick={() => setGeraet(item.id)}>
              <item.icon aria-hidden="true" />
            </Button>
          ))}
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Vorschau neu laden" title="Vorschau neu laden" onClick={() => setHolen((n) => n + 1)} disabled={!daten && !fehler}><RotateCw aria-hidden="true" /></Button>
        {adresse && (
          <a href={adresse} target="_blank" rel="noopener noreferrer" aria-label="In eigenem Browser-Tab öffnen" title="In eigenem Browser-Tab öffnen" className={buttonVariants({ variant: "ghost", size: "icon-sm" })}>
            <ExternalLink aria-hidden="true" />
          </a>
        )}
        <Button variant="ghost" size="icon-sm" aria-label="Vorschau schließen" title="Vorschau schließen" onClick={onSchliessen}><X aria-hidden="true" /></Button>
      </div>
      <div className="flex min-h-0 flex-1 justify-center overflow-auto bg-white/[0.02] p-2">
        {fehler ? (
          <p role="alert" className="p-6 text-sm text-red-300">{fehler}</p>
        ) : !daten ? (
          <p className="p-6 text-sm text-muted-foreground">Vorschau startet …</p>
        ) : !adresse ? (
          <p className="max-w-sm p-6 text-sm text-muted-foreground">
            In diesem Ordner liegt noch keine HTML-Seite. Sobald Claude eine anlegt, erscheint sie hier.
          </p>
        ) : (
          <iframe
            key={`${adresse}:${zaehler}`}
            src={adresse}
            title={`Vorschau: ${seite}`}
            sandbox="allow-scripts allow-forms allow-popups allow-modals allow-downloads"
            referrerPolicy="no-referrer"
            className="h-full rounded-md border border-white/10 bg-white"
            style={{ width: breite, maxWidth: "100%" }}
          />
        )}
      </div>
    </section>
  )
}
