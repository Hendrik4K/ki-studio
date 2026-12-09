"use client"

import { useState, type FormEvent, type SyntheticEvent } from "react"
import { cn } from "cn"
import { Check, Cloud, KeyRound, Loader2, Plus } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import {
  vivixGuthabenSetzen,
  type VivixGuthaben,
} from "@/lib/studio/use-vivix-guthaben"
import { credits } from "@/lib/studio/vivix-preise"

/** Klicks auf die kleinen Knöpfe sollen weder Vivix öffnen noch das Menü schließen. */
const nurHier = (e: SyntheticEvent) => {
  e.stopPropagation()
  e.preventDefault()
}

async function schluesselAendern(
  daten: { loeschen: true } | { schluessel: string }
): Promise<string | null> {
  try {
    const antwort = await fetch("/api/vivix", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(daten),
      cache: "no-store",
    })
    const inhalt = (await antwort.json().catch(() => ({}))) as VivixGuthaben & {
      error?: string
    }
    if (!antwort.ok) return inhalt.error ?? "Das hat nicht geklappt."
    vivixGuthabenSetzen(inhalt)
    return null
  } catch {
    return "Das Studio antwortet nicht."
  }
}

/**
 * Zeile „Vivix-Cloud“ im Rechner-Menü (Hendrik 08.12.2026). Maus auf der Zeile: statt Guthaben erscheint rechts ein
 * roter Schlüssel. Klick darauf zeigt links daneben die rote Blase „Löschen!“, ein Klick darauf löscht den Schlüssel.
 * Ohne Schlüssel steht rechts ein gestrichelter Platzhalter mit Plus, der das Eintragen öffnet.
 */
export function VivixMenuZeile({
  vivix,
  aktiv = false,
  onVivix,
  onHinzufuegen,
}: {
  vivix: VivixGuthaben | null
  /** Vivix-Cloud ist gerade gewählt: Haken wie bei „Dieser PC“ */
  aktiv?: boolean
  onVivix: () => void
  onHinzufuegen: () => void
}) {
  const [fragen, setFragen] = useState(false)
  const [loescht, setLoescht] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)
  const ohne = vivix?.schluessel === false

  const loeschen = async () => {
    setLoescht(true)
    setFehler(await schluesselAendern({ loeschen: true }))
    setLoescht(false)
    setFragen(false)
  }

  return (
    <>
      <DropdownMenuItem
        onClick={onVivix}
        className="group/vivix"
        onPointerLeave={() => setFragen(false)}
      >
        <Cloud /> Vivix-Cloud
        {ohne ? (
          <button
            type="button"
            title="Vivix-Schlüssel eintragen"
            aria-label="Vivix-Schlüssel eintragen"
            onPointerDown={nurHier}
            onMouseUp={nurHier}
            onClick={(e) => {
              nurHier(e)
              onHinzufuegen()
            }}
            className="ml-auto flex items-center gap-1 rounded-md border border-dashed border-white/35 px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:border-white/70 hover:text-foreground"
          >
            <Plus className="size-3.5" /> Schlüssel
          </button>
        ) : (
          <span className="ml-auto flex items-center gap-1.5">
            <span
              className={cn(
                "text-xs text-muted-foreground tabular-nums",
                vivix?.schluessel && "group-hover/vivix:hidden",
                fragen && "hidden"
              )}
            >
              {typeof vivix?.W === "number"
                ? `${credits(vivix.W)} W · ${credits(vivix.A ?? 0)} A`
                : vivix?.fehler
                  ? "nicht erreichbar"
                  : "…"}
            </span>
            {vivix?.schluessel ? (
              <>
                {fragen ? (
                  <button
                    type="button"
                    disabled={loescht}
                    onPointerDown={nurHier}
                    onMouseUp={nurHier}
                    onClick={(e) => {
                      nurHier(e)
                      void loeschen()
                    }}
                    className="flex items-center gap-1 rounded-full bg-red-500 px-2.5 py-0.5 text-xs font-semibold text-black transition-colors hover:bg-red-400"
                  >
                    {loescht ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : null}
                    Löschen!
                  </button>
                ) : null}
                <button
                  type="button"
                  title="Vivix-Schlüssel löschen"
                  aria-label="Vivix-Schlüssel löschen"
                  onPointerDown={nurHier}
                  onMouseUp={nurHier}
                  onClick={(e) => {
                    nurHier(e)
                    setFehler(null)
                    setFragen((alt) => !alt)
                  }}
                  className={cn(
                    "hidden rounded-md p-0.5 text-red-500 transition-colors group-hover/vivix:flex hover:bg-red-500/15",
                    fragen && "flex"
                  )}
                >
                  <KeyRound className="size-4" />
                </button>
              </>
            ) : null}
          </span>
        )}
        {aktiv ? <Check className="size-4 text-primary" /> : null}
      </DropdownMenuItem>
      {fehler ? (
        <p className="max-w-72 px-2 py-1 text-xs text-red-300">{fehler}</p>
      ) : null}
    </>
  )
}

/** Neuen Vivix-Schlüssel eintragen: geht nur auf diesem PC in ~/.config/ki-studio/vivix-api-key (nur für dich
    lesbar), wird vorher bei Vivix geprüft und danach nie wieder angezeigt. */
export function VivixSchluesselDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [wert, setWert] = useState("")
  const [laeuft, setLaeuft] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)

  const schliessen = (offen: boolean) => {
    if (!offen) {
      setWert("")
      setFehler(null)
    }
    onOpenChange(offen)
  }

  const speichern = async (e: FormEvent) => {
    e.preventDefault()
    if (!wert.trim() || laeuft) return
    setLaeuft(true)
    setFehler(null)
    const problem = await schluesselAendern({ schluessel: wert.trim() })
    setLaeuft(false)
    if (problem) setFehler(problem)
    else schliessen(false)
  }

  return (
    <Dialog open={open} onOpenChange={schliessen}>
      <DialogContent size="sm">
        <form onSubmit={(e) => void speichern(e)} className="contents">
          <DialogHeader>
            <DialogTitle>Vivix-Schlüssel eintragen</DialogTitle>
          </DialogHeader>
          <DialogBody>
            <div className="flex flex-col gap-3 text-sm">
              <p className="text-muted-foreground">
                Den API-Schlüssel findest du in deinem Vivix-Konto unter „API
                Keys“. Er wird nur auf diesem PC gespeichert, vorher bei Vivix
                geprüft und danach nie wieder angezeigt.
              </p>
              <Input
                type="password"
                autoComplete="off"
                spellCheck={false}
                autoFocus
                placeholder="Schlüssel hier einfügen"
                value={wert}
                onChange={(e) => setWert(e.target.value)}
              />
              {fehler ? <p className="text-xs text-red-300">{fehler}</p> : null}
            </div>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => schliessen(false)}
            >
              Abbrechen
            </Button>
            <Button type="submit" disabled={!wert.trim() || laeuft}>
              {laeuft ? <Loader2 className="animate-spin" /> : null}
              Prüfen und speichern
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
